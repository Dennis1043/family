// Register user
function register() {
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;
  
  if (!email || !password) return alert("Enter email and password");

  auth.createUserWithEmailAndPassword(email, password)
    .then(() => alert("Registered successfully"))
    .catch(err => alert(err.message));
}

// Login user
function login() {
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;

  auth.signInWithEmailAndPassword(email, password)
    .catch(err => alert(err.message));
}

// Logout user
function logout() {
  auth.signOut();
}

// Listen for auth state changes
auth.onAuthStateChanged(user => {
  if (user) {
    document.querySelector(".login-container").style.display = "none";
    document.getElementById("dashboard").style.display = "block";

    // Load contributions
    db.collection("contributions").where("userId", "==", user.uid).get()
      .then(snapshot => {
        let total = 0;
        snapshot.forEach(doc => total += doc.data().amount);
        document.getElementById("totalContributions").innerText = total;
      });

    // Load loans
    db.collection("loans").where("userId", "==", user.uid).where("status", "==", "approved").get()
      .then(snapshot => {
        let balance = 0;
        snapshot.forEach(doc => balance += doc.data().amount);
        document.getElementById("loanBalance").innerText = balance;
      });

    // Load fines
    db.collection("fines").where("userId", "==", user.uid).get()
      .then(snapshot => {
        let fineTotal = 0;
        snapshot.forEach(doc => fineTotal += doc.data().amount);
        document.getElementById("totalFines").innerText = fineTotal;
      });

  } else {
    document.querySelector(".login-container").style.display = "block";
    document.getElementById("dashboard").style.display = "none";
  }
});

// Make contribution
function makeContribution() {
  const user = auth.currentUser;
  if (!user) return alert("Login first!");

  const amount = prompt("Enter contribution amount in Ksh:");
  if (!amount) return;

  db.collection("contributions").add({
    userId: user.uid,
    amount: Number(amount),
    date: new Date()
  }).then(() => alert("Contribution recorded"));
}

// Request loan
function requestLoan() {
  const user = auth.currentUser;
  if (!user) return alert("Login first!");

  const amount = prompt("Enter loan amount in Ksh:");
  if (!amount) return;

  db.collection("loans").add({
    userId: user.uid,
    amount: Number(amount),
    status: "pending",
    date: new Date()
  }).then(() => alert("Loan requested"));
}

function viewHistory() {
  alert("History feature coming soon!");
}
