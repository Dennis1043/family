// server.js
import express from "express";
import cors from "cors";

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json()); // Parse JSON bodies
app.use(express.urlencoded({ extended: true })); // Parse form-data

// Example STK Push route
app.post("/stkpush", async (req, res) => {
    try {
        let { phone, amount, reason } = req.body;

        // Validation
        if (!phone || !amount || !reason) {
            return res.status(400).json({
                error: "Missing required fields",
                details: { phone, amount, reason }
            });
        }

        // Clean up phone number (remove spaces, +, etc.)
        phone = phone.toString().replace(/\D/g, "");

        // You can add your M-Pesa STK Push logic here
        console.log("STK Push request:", { phone, amount, reason });

        // Simulated success response
        res.json({ message: "STK Push initiated successfully", phone, amount, reason });
    } catch (err) {
        console.error("STK Push Error:", err);
        res.status(500).json({ error: "STK Push failed", details: err.message });
    }
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
