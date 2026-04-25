const express = require("express");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const bcrypt = require("bcryptjs");

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_DIR = path.join(__dirname, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const DB_FILE = path.join(DATA_DIR, "db.json");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const DAYS = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];

function id(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
function todayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}
function dayName(dateKey) {
  const d = new Date(dateKey + "T12:00:00");
  return DAYS[d.getDay()];
}
function defaultDb() {
  return {
    users: [{
      id: "admin_1",
      name: "Administrator",
      email: "admin@kvali-jke.dk",
      role: "admin",
      passwordHash: bcrypt.hashSync("admin123", 10),
      mustChangePassword: true,
      employeeId: null,
      createdAt: new Date().toISOString()
    }],
    employees: [],
    properties: [],
    assignments: [],
    cases: [],
    documents: [],
    reviews: [],
    updatedAt: new Date().toISOString()
  };
}
function normalize(db) {
  if (!db.users || !db.users.length) db.users = defaultDb().users;
  if (!db.employees) db.employees = [];
  if (!db.properties) db.properties = [];
  if (!db.assignments) db.assignments = [];
  if (!db.cases) db.cases = [];
  if (!db.documents) db.documents = [];
  if (!db.reviews) db.reviews = [];

  // Migration fra ældre version: assignedTo på property bliver til assignment uden dage.
  db.properties.forEach(p => {
    if (!("street" in p)) p.street = p.address || "";
    if (!("postalCode" in p)) p.postalCode = "";
    if (!("city" in p)) p.city = "";
    if (p.assignedTo && !db.assignments.some(a => a.propertyId === p.id && a.employeeId === p.assignedTo)) {
      db.assignments.push({
        id: id("asg"),
        propertyId: p.id,
        employeeId: p.assignedTo,
        days: [],
        active: true,
        createdAt: new Date().toISOString()
      });
      delete p.assignedTo;
    }
  });
  return db;
}
function readDb() {
  if (!fs.existsSync(DB_FILE)) {
    const db = defaultDb();
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
    return db;
  }
  try {
    return normalize(JSON.parse(fs.readFileSync(DB_FILE, "utf8")));
  } catch {
    return defaultDb();
  }
}
function writeDb(db) {
  db.updatedAt = new Date().toISOString();
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}
function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    employeeId: user.employeeId || null,
    mustChangePassword: !!user.mustChangePassword
  };
}
function getUser(req, db) {
  const userId = req.headers["x-user-id"];
  return userId ? db.users.find(u => u.id === userId) || null : null;
}
function requireUser(req, res, next) {
  const db = readDb();
  const user = getUser(req, db);
  if (!user) return res.status(401).json({ error: "Ikke logget ind" });
  req.db = db;
  req.user = user;
  next();
}
function requireAdmin(req, res, next) {
  if (req.user.role !== "admin") return res.status(403).json({ error: "Kun administrator" });
  next();
}

function ensureCasesForDate(db, dateKey = todayKey()) {
  const day = dayName(dateKey);
  const activeAssignments = db.assignments.filter(a => a.active && Array.isArray(a.days) && a.days.includes(day));
  for (const a of activeAssignments) {
    const property = db.properties.find(p => p.id === a.propertyId);
    const employee = db.employees.find(e => e.id === a.employeeId);
    if (!property || !employee) continue;
    const exists = db.cases.some(c => c.propertyId === a.propertyId && c.employeeId === a.employeeId && c.date === dateKey);
    if (!exists) {
      db.cases.push({
        id: id("case"),
        propertyId: a.propertyId,
        employeeId: a.employeeId,
        assignmentId: a.id,
        date: dateKey,
        day,
        status: "Planlagt",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }
  }
  writeDb(db);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || ".jpg") || ".jpg";
    cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
  }
});
const upload = multer({ storage });

app.use(express.json({ limit: "20mb" }));
app.use("/uploads", express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, "public")));

app.post("/api/login", (req, res) => {
  const db = readDb();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = db.users.find(u => String(u.email).toLowerCase() === email);
  if (!user || !bcrypt.compareSync(password, user.passwordHash)) return res.status(401).json({ error: "Forkert email eller kode" });
  res.json({ user: publicUser(user) });
});

app.post("/api/change-password", requireUser, (req, res) => {
  const newPassword = String(req.body.newPassword || "");
  if (newPassword.length < 6) return res.status(400).json({ error: "Koden skal være mindst 6 tegn" });
  req.user.passwordHash = bcrypt.hashSync(newPassword, 10);
  req.user.mustChangePassword = false;
  writeDb(req.db);
  res.json({ user: publicUser(req.user) });
});

app.get("/api/state", requireUser, (req, res) => {
  const db = req.db;
  const date = req.query.date || todayKey();
  ensureCasesForDate(db, date);

  if (req.user.role === "admin") {
    return res.json({
      user: publicUser(req.user),
      today: date,
      users: db.users.map(publicUser),
      employees: db.employees,
      properties: db.properties,
      assignments: db.assignments,
      cases: db.cases,
      documents: db.documents,
      reviews: db.reviews
    });
  }

  const employeeId = req.user.employeeId;
  const employeeCases = db.cases.filter(c => c.employeeId === employeeId);
  const propertyIds = new Set(employeeCases.map(c => c.propertyId));
  const caseIds = new Set(employeeCases.map(c => c.id));

  res.json({
    user: publicUser(req.user),
    today: date,
    users: [],
    employees: db.employees.filter(e => e.id === employeeId),
    properties: db.properties.filter(p => propertyIds.has(p.id)),
    assignments: db.assignments.filter(a => a.employeeId === employeeId),
    cases: employeeCases,
    documents: db.documents.filter(d => caseIds.has(d.caseId)),
    reviews: db.reviews.filter(r => caseIds.has(r.caseId))
  });
});

app.post("/api/generate-cases", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  const date = req.body.date || todayKey();
  ensureCasesForDate(db, date);
  res.json({ ok: true, date, day: dayName(date) });
});

app.post("/api/employees", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  const email = String(req.body.email || "").trim().toLowerCase();
  const tempPassword = String(req.body.tempPassword || "").trim();
  if (!req.body.name) return res.status(400).json({ error: "Navn mangler" });
  if (!email) return res.status(400).json({ error: "Email mangler" });
  if (!tempPassword || tempPassword.length < 6) return res.status(400).json({ error: "Midlertidig kode skal være mindst 6 tegn" });
  if (db.users.some(u => String(u.email).toLowerCase() === email)) return res.status(400).json({ error: "Email findes allerede" });

  const employee = {
    id: id("emp"),
    name: req.body.name,
    email,
    phone: req.body.phone || "",
    title: req.body.title || "",
    photo: req.body.photo || "",
    createdAt: new Date().toISOString()
  };
  const user = {
    id: id("user"),
    name: employee.name,
    email,
    role: "employee",
    passwordHash: bcrypt.hashSync(tempPassword, 10),
    mustChangePassword: true,
    employeeId: employee.id,
    createdAt: new Date().toISOString()
  };
  db.employees.push(employee);
  db.users.push(user);
  writeDb(db);
  res.json({ employee, user: publicUser(user) });
});

app.delete("/api/employees/:id", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  db.employees = db.employees.filter(e => e.id !== req.params.id);
  db.users = db.users.filter(u => u.employeeId !== req.params.id);
  db.assignments = db.assignments.filter(a => a.employeeId !== req.params.id);
  writeDb(db);
  res.json({ ok: true });
});

app.post("/api/reset-employee-password", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  const tempPassword = String(req.body.tempPassword || "");
  if (tempPassword.length < 6) return res.status(400).json({ error: "Midlertidig kode skal være mindst 6 tegn" });
  const user = db.users.find(u => u.employeeId === req.body.employeeId);
  if (!user) return res.status(404).json({ error: "Bruger findes ikke" });
  user.passwordHash = bcrypt.hashSync(tempPassword, 10);
  user.mustChangePassword = true;
  writeDb(db);
  res.json({ user: publicUser(user) });
});

app.post("/api/properties", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  if (!req.body.name || !(req.body.address || req.body.street) || !req.body.postalCode || !req.body.city) return res.status(400).json({ error: "Navn, adresse, postnummer og by mangler" });
  const property = {
    id: id("prop"),
    name: req.body.name,
    address: req.body.address || req.body.street || "",
    street: req.body.street || req.body.address || "",
    postalCode: req.body.postalCode || "",
    city: req.body.city || "",
    notes: req.body.notes || "",
    active: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  db.properties.push(property);
  writeDb(db);
  res.json(property);
});

app.patch("/api/properties/:id", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  const p = db.properties.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: "Ejendom findes ikke" });
  if ("name" in req.body) p.name = req.body.name;
  if ("address" in req.body) p.address = req.body.address;
  if ("notes" in req.body) p.notes = req.body.notes;
  if ("active" in req.body) p.active = !!req.body.active;
  p.updatedAt = new Date().toISOString();
  writeDb(db);
  res.json(p);
});

app.delete("/api/properties/:id", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  const propertyId = req.params.id;
  const caseIds = db.cases.filter(c => c.propertyId === propertyId).map(c => c.id);

  db.properties = db.properties.filter(p => p.id !== propertyId);
  db.assignments = db.assignments.filter(a => a.propertyId !== propertyId);
  db.cases = db.cases.filter(c => c.propertyId !== propertyId);
  db.documents = db.documents.filter(d => d.propertyId !== propertyId && !caseIds.includes(d.caseId));
  db.reviews = db.reviews.filter(r => r.propertyId !== propertyId && !caseIds.includes(r.caseId));

  writeDb(db);
  res.json({ ok: true, deleted: true });
});

app.post("/api/assignments", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  const propertyId = req.body.propertyId;
  const employeeId = req.body.employeeId;
  const days = Array.isArray(req.body.days) ? req.body.days : [];
  if (!propertyId || !employeeId) return res.status(400).json({ error: "Vælg ejendom og medarbejder" });
  const property = db.properties.find(p => p.id === propertyId);
  const employee = db.employees.find(e => e.id === employeeId);
  if (!property || !employee) return res.status(404).json({ error: "Ejendom eller medarbejder findes ikke" });

  let assignment = db.assignments.find(a => a.propertyId === propertyId && a.employeeId === employeeId);
  if (!assignment) {
    assignment = { id: id("asg"), propertyId, employeeId, days, active: true, createdAt: new Date().toISOString() };
    db.assignments.push(assignment);
  } else {
    assignment.days = days;
    assignment.active = true;
    assignment.updatedAt = new Date().toISOString();
  }
  ensureCasesForDate(db, todayKey());
  writeDb(db);
  res.json(assignment);
});

app.patch("/api/assignments/:id", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  const a = db.assignments.find(x => x.id === req.params.id);
  if (!a) return res.status(404).json({ error: "Tildeling findes ikke" });
  if (Array.isArray(req.body.days)) a.days = req.body.days;
  if ("active" in req.body) a.active = !!req.body.active;
  a.updatedAt = new Date().toISOString();
  ensureCasesForDate(db, todayKey());
  writeDb(db);
  res.json(a);
});

app.delete("/api/assignments/:id", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  const a = db.assignments.find(x => x.id === req.params.id);
  if (a) a.active = false;
  writeDb(db);
  res.json({ ok: true });
});

app.post("/api/documents", requireUser, upload.single("image"), (req, res) => {
  const db = req.db;
  const c = db.cases.find(x => x.id === req.body.caseId);
  if (!c) return res.status(404).json({ error: "Sag findes ikke" });
  if (req.user.role !== "admin" && c.employeeId !== req.user.employeeId) return res.status(403).json({ error: "Du har ikke adgang til denne sag" });

  const employee = db.employees.find(e => e.id === c.employeeId);
  const document = {
    id: id("doc"),
    caseId: c.id,
    propertyId: c.propertyId,
    employeeId: c.employeeId,
    by: employee ? employee.name : req.user.name,
    label: req.body.label || "Dokumentation",
    imageUrl: req.file ? `/uploads/${req.file.filename}` : "",
    uploadedAt: new Date().toISOString()
  };
  db.documents.push(document);
  c.status = "Afventer kvalitetskontrol";
  c.updatedAt = new Date().toISOString();
  writeDb(db);
  res.json(document);
});

app.post("/api/reviews", requireUser, requireAdmin, (req, res) => {
  const db = req.db;
  const c = db.cases.find(x => x.id === req.body.caseId);
  if (!c) return res.status(404).json({ error: "Sag findes ikke" });
  const property = db.properties.find(p => p.id === c.propertyId);
  const employee = db.employees.find(e => e.id === c.employeeId);

  const review = {
    id: id("review"),
    caseId: c.id,
    propertyId: c.propertyId,
    propertyName: property?.name || "",
    propertyAddress: property ? [property.street || property.address, [property.postalCode, property.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "",
    employeeId: c.employeeId,
    employeeName: employee?.name || "Ingen",
    date: c.date,
    day: c.day,
    status: req.body.status || "Godkendt",
    comment: req.body.comment || "",
    reviewedBy: req.user.name,
    reviewedAt: new Date().toISOString(),
    documents: db.documents.filter(d => d.caseId === c.id)
  };
  db.reviews.push(review);
  c.status = review.status === "Godkendt" ? "Godkendt" : "Afvist";
  c.updatedAt = new Date().toISOString();
  writeDb(db);
  res.json(review);
});

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, async () => {
  console.log(`Kvali..Jke kører på http://localhost:${PORT}`);
  console.log("Standard admin-login: admin@kvali-jke.dk / admin123");
  if (process.env.OPEN_BROWSER === "1") {
    try {
      const open = (await import("open")).default;
      await open(`http://localhost:${PORT}`);
    } catch {}
  }
});
