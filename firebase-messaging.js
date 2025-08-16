// Import Firebase scripts for messaging
importScripts("https://www.gstatic.com/firebasejs/10.5.2/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.5.2/firebase-messaging-compat.js");

// Your Firebase project config (update with your own)
const firebaseConfig = {
  apiKey: "AIzaSyCzRh_5_IhtpduiRh9hKiHKMyI7QzVML1g",
  authDomain: "chama-96d8d.firebaseapp.com",
  projectId: "chama-96d8d",
  storageBucket: "chama-96d8d.firebasestorage.app",
  messagingSenderId: "849028550491",
  appId: "1:849028550491:web:8bfbd1d13bb62f6f13d47e"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);

// Initialize messaging
const messaging = firebase.messaging();

// Handle background messages
messaging.onBackgroundMessage(function(payload) {
  console.log("[firebase-messaging-sw.js] Received background message ", payload);
  const notificationTitle = payload.notification.title;
  const notificationOptions = {
    body: payload.notification.body,
    icon: '/logo.png' // optional
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

