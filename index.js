// index.js
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const bodyParser = require('body-parser');
const admin = require('firebase-admin');

const app = express();
app.use(cors());
app.use(bodyParser.json());

// ---------- ENV VARS you must set on Render ----------
const {
  MPESA_CONSUMER_KEY,
  MPESA_CONSUMER_SECRET,
  MPESA_SHORTCODE,
  MPESA_PASSKEY,
  MPESA_ENV,           // "sandbox" or "production"
  BASE_URL,            // public URL of this service, e.g. https://your-service.onrender.com
  FIREBASE_SERVICE_ACCOUNT // JSON string of service account (see instructions)
} = process.env;

if (!FIREBASE_SERVICE_ACCOUNT) {
  console.error('Missing FIREBASE_SERVICE_ACCOUNT env var');
  process.exit(1);
}

// Initialize Firebase Admin
const serviceAccount = JSON.parse(FIREBASE_SERVICE_ACCOUNT);
// some render consoles escape newline as \n, fix that:
if (typeof serviceAccount.private_key === 'string') {
  serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
}
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});
const db = admin.firestore();

// Choose mpesa host depending on env
const MPESA_BASE = (MPESA_ENV === 'production')
  ? 'https://api.safaricom.co.ke'
  : 'https://sandbox.safaricom.co.ke';

// Helper to get access token
async function getAccessToken() {
  const auth = Buffer.from(`${MPESA_CONSUMER_KEY}:${MPESA_CONSUMER_SECRET}`).toString('base64');
  const url = `${MPESA_BASE}/oauth/v1/generate?grant_type=client_credentials`;
  const res = await axios.get(url, { headers: { Authorization: `Basic ${auth}` }});
  return res.data.access_token;
}

function mkTimestamp() {
  return new Date().toISOString().replace(/[^0-9]/g, '').slice(0,14);
}

// Initiate STK Push
app.post('/stkpush', async (req, res) => {
  try {
    const { phone, amount, userId, note } = req.body;
    if (!phone || !amount) return res.status(400).json({ error: 'phone and amount required' });

    // Validate phone (basic)
    if (!/^2547\d{8}$/.test(phone)) {
      return res.status(400).json({ error: 'phone must be in format 2547XXXXXXXX' });
    }

    const token = await getAccessToken();
    const timestamp = mkTimestamp();
    const password = Buffer.from(`${MPESA_SHORTCODE}${MPESA_PASSKEY}${timestamp}`).toString('base64');

    const payload = {
      BusinessShortCode: MPESA_SHORTCODE,
      Password: password,
      Timestamp: timestamp,
      TransactionType: "CustomerPayBillOnline",
      Amount: Number(amount),
      PartyA: phone,
      PartyB: MPESA_SHORTCODE,
      PhoneNumber: phone,
      CallBackURL: `${BASE_URL.replace(/\/$/, '')}/callback/stkpush`,
      AccountReference: userId || (phone),
      TransactionDesc: note || "Chama Payment"
    };

    // Send STK push
    const resp = await axios.post(`${MPESA_BASE}/mpesa/stkpush/v1/processrequest`, payload, {
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    });

    // Save initial request to Firestore for later mapping
    const resData = resp.data || {};
    const doc = {
      userId: userId || null,
      phone,
      amount: Number(amount),
      payload,
      response: resData,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    };
    const docRef = await db.collection('stk_requests').add(doc);

    // If response includes CheckoutRequestID, store it in the doc for lookup
    if (resData.CheckoutRequestID) {
      await docRef.update({ CheckoutRequestID: resData.CheckoutRequestID, MerchantRequestID: resData.MerchantRequestID || null });
    }

    return res.json({ success: true, data: resData });
  } catch (err) {
    console.error('STK Push error:', err.response?.data || err.message || err);
    return res.status(500).json({ error: 'STK Push failed', details: err.response?.data || err.message });
  }
});

// MPESA callback endpoint
app.post('/callback/stkpush', async (req, res) => {
  // Safaricom expects a quick 200 OK response to acknowledge
  res.status(200).send('OK');

  try {
    const body = req.body || {};
    console.log('STK Callback:', JSON.stringify(body).slice(0,2000));

    const stkCallback = body.Body?.stkCallback || body.stkCallback || null;
    if (!stkCallback) {
      console.warn('No stkCallback in payload');
      return;
    }

    const { MerchantRequestID, CheckoutRequestID, ResultCode, ResultDesc, CallbackMetadata } = stkCallback;
    const resultCode = Number(ResultCode);

    // Find our original request (by CheckoutRequestID if present)
    let userId = null;
    try {
      if (CheckoutRequestID) {
        const q = await db.collection('stk_requests').where('response.CheckoutRequestID', '==', CheckoutRequestID).limit(1).get();
        if (q.size === 0) {
          // fallback: search CheckoutRequestID field directly
          const q2 = await db.collection('stk_requests').where('CheckoutRequestID', '==', CheckoutRequestID).limit(1).get();
          if (!q2.empty) {
            userId = q2.docs[0].data().userId || null;
          }
        } else {
          userId = q.docs[0].data().userId || null;
        }
      }
    } catch (ee) {
      console.error('Error looking up stk_requests:', ee);
    }

    // Parse callback metadata (array of items)
    let amount = null, mpesaReceipt = null, transactionDate = null, phone = null;
    if (CallbackMetadata && Array.isArray(CallbackMetadata.Item)) {
      CallbackMetadata.Item.forEach(i => {
        const name = i.Name || i.name;
        if (name === 'Amount') amount = i.Value || i.value;
        if (name === 'MpesaReceiptNumber') mpesaReceipt = i.Value || i.value;
        if (name === 'TransactionDate') transactionDate = i.Value || i.value;
        if (name === 'PhoneNumber') phone = i.Value || i.value;
      });
    }

    // Write a record regardless of success/failure for tracing
    const repaymentDoc = {
      userId: userId || null,
      amount: amount || null,
      phone: phone || null,
      note: null,
      merchantRequestID: MerchantRequestID || null,
      checkoutRequestID: CheckoutRequestID || null,
      resultCode,
      resultDesc: ResultDesc || null,
      mpesaReceipt: mpesaReceipt || null,
      transactionDate: transactionDate ? String(transactionDate) : null,
      callbackRaw: stkCallback,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    };

    // Save into 'stk_callbacks' for auditing
    await db.collection('stk_callbacks').add(repaymentDoc);

    // Only create a confirmed repayment record when ResultCode == 0 (success)
    if (resultCode === 0) {
      await db.collection('loan_repayments').add({
        userId: userId || null,
        amount: amount || null,
        phone: phone || null,
        note: null,
        mpesaReceipt: mpesaReceipt || null,
        transactionDate: transactionDate ? String(transactionDate) : null,
        merchantRequestID: MerchantRequestID || null,
        checkoutRequestID: CheckoutRequestID || null,
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
        status: 'success'
      });

      // Optionally update stk_requests doc to mark it succeeded
      try {
        const q = await db.collection('stk_requests').where('CheckoutRequestID', '==', CheckoutRequestID).limit(1).get();
        if (!q.empty) {
          await q.docs[0].ref.update({ status: 'success', mpesaReceipt, transactionDate });
        }
      } catch (err) {
        console.warn('Could not update stk_requests status', err);
      }
    } else {
      // store failure info on request if we can find it
      try {
        const q = await db.collection('stk_requests').where('CheckoutRequestID', '==', CheckoutRequestID).limit(1).get();
        if (!q.empty) {
          await q.docs[0].ref.update({ status: 'failed', resultCode, resultDesc: ResultDesc });
        }
      } catch (err) {
        console.warn('Could not update stk_requests failure', err);
      }
    }
  } catch (err) {
    console.error('Error processing callback:', err);
  }
});

// Health-check
app.get('/', (req, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server started on ${PORT}`));
