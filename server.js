
/*
  Fundación Proteger - Backend Express + SQLite
  Funcionalidades: login, CRUD (Pacientes, Historia Clínica, Turnos, Inventario, Gastos),
  Libro Diario/Balance auto, uploads, export CSV, PWA static.
  Usuario inicial: admin / 1234
*/
const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();
const multer = require('multer');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'data', 'proteger.db');

fs.mkdirSync(path.join(__dirname,'data'), { recursive: true });
const db = new sqlite3.Database(DB_PATH);

// Basic hardening
app.disable('x-powered-by');

// Middleware
app.use(cors());
app.use(express.json({limit: '10mb'}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(session({
  secret: 'proteger-secret-key',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000*60*60*8 } // 8h
}));

// Static (frontend + PWA)
app.use('/', express.static(path.join(__dirname, 'public')));

// File uploads
const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random()*1e9);
    cb(null, unique + '-' + file.originalname.replace(/\s+/g,'_'));
  }
});
const upload = multer({ storage });

// ---------- DB INIT ----------
const schemaSQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin'
);

CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  age INTEGER,
  address TEXT,
  birthdate TEXT,
  nationality TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS clinical_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  professional TEXT,
  diagnosis TEXT,
  treatment TEXT,
  notes TEXT,
  attachments TEXT, -- JSON array of filenames
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER,
  day TEXT,
  time TEXT,
  date TEXT,
  note TEXT,
  status TEXT DEFAULT 'scheduled',
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  photo TEXT,
  name TEXT NOT NULL,
  description TEXT,
  quantity REAL DEFAULT 0,
  movement TEXT CHECK(movement IN ('entrada','salida')),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  type TEXT CHECK(type IN ('ingreso','egreso')) NOT NULL,
  category TEXT,
  amount REAL NOT NULL,
  description TEXT,
  invoice_photo TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user TEXT,
  action TEXT,
  entity TEXT,
  entity_id INTEGER,
  at TEXT DEFAULT (datetime('now'))
);
`;

db.serialize(() => {
  db.exec(schemaSQL);

  // seed admin if not exists
  db.get("SELECT id FROM users WHERE username = 'admin'", (err, row) => {
    if (!row) {
      db.run("INSERT INTO users (username,password,role) VALUES (?,?,?)",
        ['admin','1234','admin']);
      console.log('Seeded admin/1234');
    }
  });
});

// ---------- Helpers ----------
function requireAuth(req,res,next){
  if (req.session && req.session.user) return next();
  return res.status(401).json({error:'Unauthorized'});
}
function logAction(user, action, entity, entity_id){
  db.run("INSERT INTO logs (user, action, entity, entity_id) VALUES (?,?,?,?)",
    [user, action, entity, entity_id||null]);
}

// ---------- Auth ----------
app.post('/api/login', (req,res)=>{
  const {username,password} = req.body;
  db.get("SELECT * FROM users WHERE username=? AND password=?", [username,password], (err,row)=>{
    if (row){
      req.session.user = { id: row.id, username: row.username, role: row.role };
      return res.json({ok:true, user:req.session.user});
    }
    return res.status(401).json({error:'Credenciales inválidas'});
  });
});

app.post('/api/logout', (req,res)=>{
  req.session.destroy(()=> res.json({ok:true}));
});

app.get('/api/me', (req,res)=>{
  res.json({user: req.session.user || null});
});

// ---------- Generic CSV Export ----------
function exportTableCSV(res, table, headersMap){
  const cols = Object.keys(headersMap);
  const headers = Object.values(headersMap).join(',');
  db.all(`SELECT ${cols.join(',')} FROM ${table}`, (err, rows)=>{
    if (err) return res.status(500).send('Error');
    let csv = headers + '\n';
    for (const r of rows){
      const line = cols.map(c => {
        const v = (r[c]!==null && r[c]!==undefined) ? String(r[c]).replace(/"/g,'""') : '';
        return `"${v}"`;
      }).join(',');
      csv += line + '\n';
    }
    res.setHeader('Content-Type','text/csv; charset=utf-8');
    res.setHeader('Content-Disposition',`attachment; filename="${table}.csv"`);
    res.send(csv);
  });
}

app.get('/api/export/:table.csv', requireAuth, (req,res)=>{
  const t = req.params.table;
  const maps = {
    patients: {id:'ID',name:'Nombre',age:'Edad',address:'Dirección',birthdate:'Nacimiento',nationality:'Nacionalidad',created_at:'Creado'},
    expenses: {id:'ID',date:'Fecha',type:'Tipo',category:'Categoría',amount:'Monto',description:'Descripción',created_at:'Creado'},
    inventory:{id:'ID',name:'Nombre',description:'Descripción',quantity:'Cantidad',movement:'Movimiento',created_at:'Creado'},
    appointments:{id:'ID',patient_id:'PacienteID',date:'Fecha',time:'Hora',day:'Día',note:'Nota',status:'Estado'}
  };
  if (!maps[t]) return res.status(400).json({error:'Tabla no exportable'});
  exportTableCSV(res, t, maps[t]);
});

// ---------- Uploads ----------
app.post('/api/upload', requireAuth, upload.single('file'), (req,res)=>{
  res.json({ok:true, filename: path.basename(req.file.path)});
});

// ---------- Patients CRUD ----------
app.get('/api/patients', requireAuth, (req,res)=>{
  const q = req.query.q;
  if (q){
    db.all("SELECT * FROM patients WHERE name LIKE ? ORDER BY id DESC", [`%${q}%`], (e,rows)=> res.json(rows));
  } else {
    db.all("SELECT * FROM patients ORDER BY id DESC", (e,rows)=> res.json(rows));
  }
});
app.post('/api/patients', requireAuth, (req,res)=>{
  const {name,age,address,birthdate,nationality} = req.body;
  db.run("INSERT INTO patients (name,age,address,birthdate,nationality) VALUES (?,?,?,?,?)",
    [name,age||null,address||null,birthdate||null,nationality||null],
    function(e){ 
      if(e) return res.status(500).json({error:'DB'});
      logAction(req.session.user.username,'create','patients',this.lastID);
      res.json({id:this.lastID}); 
    });
});
app.put('/api/patients/:id', requireAuth, (req,res)=>{
  const {name,age,address,birthdate,nationality} = req.body;
  db.run("UPDATE patients SET name=?, age=?, address=?, birthdate=?, nationality=? WHERE id=?",
    [name,age,address,birthdate,nationality,req.params.id],
    function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'update','patients',req.params.id); res.json({ok:true}); });
});
app.delete('/api/patients/:id', requireAuth, (req,res)=>{
  db.run("DELETE FROM patients WHERE id=?", [req.params.id], function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'delete','patients',req.params.id); res.json({ok:true}); });
});

// ---------- Clinical Records ----------
app.get('/api/clinical', requireAuth, (req,res)=>{
  db.all("SELECT * FROM clinical_records ORDER BY date DESC, id DESC", (e,rows)=> res.json(rows));
});
app.post('/api/clinical', requireAuth, (req,res)=>{
  const {patient_id,date,professional,diagnosis,treatment,notes,attachments} = req.body;
  db.run(`INSERT INTO clinical_records (patient_id,date,professional,diagnosis,treatment,notes,attachments) VALUES (?,?,?,?,?,?,?)`,
    [patient_id,date,professional,diagnosis,treatment,notes,JSON.stringify(attachments||[])],
    function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'create','clinical_records',this.lastID); res.json({id:this.lastID}); });
});
app.delete('/api/clinical/:id', requireAuth, (req,res)=>{
  db.run("DELETE FROM clinical_records WHERE id=?", [req.params.id], function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'delete','clinical_records',req.params.id); res.json({ok:true}); });
});

// ---------- Appointments ----------
app.get('/api/appointments', requireAuth, (req,res)=>{
  db.all("SELECT * FROM appointments ORDER BY date DESC, id DESC", (e,rows)=> res.json(rows));
});
app.post('/api/appointments', requireAuth, (req,res)=>{
  const {patient_id,day,time,date,note,status} = req.body;
  db.run(`INSERT INTO appointments (patient_id,day,time,date,note,status) VALUES (?,?,?,?,?,?)`,
    [patient_id||null,day,time,date,note,status||'scheduled'],
    function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'create','appointments',this.lastID); res.json({id:this.lastID}); });
});
app.put('/api/appointments/:id', requireAuth, (req,res)=>{
  const {patient_id,day,time,date,note,status} = req.body;
  db.run(`UPDATE appointments SET patient_id=?, day=?, time=?, date=?, note=?, status=? WHERE id=?`,
    [patient_id||null,day,time,date,note,status,req.params.id],
    function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'update','appointments',req.params.id); res.json({ok:true}); });
});
app.delete('/api/appointments/:id', requireAuth, (req,res)=>{
  db.run("DELETE FROM appointments WHERE id=?", [req.params.id], function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'delete','appointments',req.params.id); res.json({ok:true}); });
});

// ---------- Inventory ----------
app.get('/api/inventory', requireAuth, (req,res)=>{
  db.all("SELECT * FROM inventory ORDER BY id DESC", (e,rows)=> res.json(rows));
});
app.post('/api/inventory', requireAuth, (req,res)=>{
  const {photo,name,description,quantity,movement} = req.body;
  db.run(`INSERT INTO inventory (photo,name,description,quantity,movement) VALUES (?,?,?,?,?)`,
    [photo||null,name,description||null,quantity||0,movement||'entrada'],
    function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'create','inventory',this.lastID); res.json({id:this.lastID}); });
});
app.put('/api/inventory/:id', requireAuth, (req,res)=>{
  const {photo,name,description,quantity,movement} = req.body;
  db.run(`UPDATE inventory SET photo=?, name=?, description=?, quantity=?, movement=? WHERE id=?`,
    [photo||null,name,description||null,quantity||0,movement,req.params.id],
    function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'update','inventory',req.params.id); res.json({ok:true}); });
});
app.delete('/api/inventory/:id', requireAuth, (req,res)=>{
  db.run("DELETE FROM inventory WHERE id=?", [req.params.id], function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'delete','inventory',req.params.id); res.json({ok:true}); });
});

// ---------- Expenses + Auto Ledger ----------
app.get('/api/expenses', requireAuth, (req,res)=>{
  db.all("SELECT * FROM expenses ORDER BY date DESC, id DESC", (e,rows)=> res.json(rows));
});
app.post('/api/expenses', requireAuth, upload.single('invoice'), (req,res)=>{
  const {date,type,category,amount,description} = req.body;
  const invoice_photo = req.file ? path.basename(req.file.path) : null;
  db.run(`INSERT INTO expenses (date,type,category,amount,description,invoice_photo) VALUES (?,?,?,?,?,?)`,
    [date,type,category,amount,description,invoice_photo],
    function(e){ if(e) return res.status(500).json({error:'DB'}); logAction(req.session.user.username,'create','expenses',this.lastID); res.json({id:this.lastID}); });
});

// Libro Diario (calculated view)
app.get('/api/ledger/daily', requireAuth, (req,res)=>{
  // group by date; sum ingresos-egresos
  const sql = `
    SELECT date, 
      SUM(CASE WHEN type='ingreso' THEN amount ELSE 0 END) as ingresos,
      SUM(CASE WHEN type='egreso' THEN amount ELSE 0 END) as egresos,
      (SUM(CASE WHEN type='ingreso' THEN amount ELSE 0 END) - SUM(CASE WHEN type='egreso' THEN amount ELSE 0 END)) as balance
    FROM expenses
    GROUP BY date
    ORDER BY date DESC
  `;
  db.all(sql, (e,rows)=> res.json(rows||[]));
});

// Libro Balance (annual)
app.get('/api/ledger/annual', requireAuth, (req,res)=>{
  const sql = `
    SELECT substr(date,1,4) as year,
      SUM(CASE WHEN type='ingreso' THEN amount ELSE 0 END) as ingresos,
      SUM(CASE WHEN type='egreso' THEN amount ELSE 0 END) as egresos,
      (SUM(CASE WHEN type='ingreso' THEN amount ELSE 0 END) - SUM(CASE WHEN type='egreso' THEN amount ELSE 0 END)) as balance
    FROM expenses
    GROUP BY year
    ORDER BY year DESC
  `;
  db.all(sql, (e,rows)=> res.json(rows||[]));
});

// ---------- Start ----------
app.listen(PORT, ()=>{
  console.log(`Fundación Proteger backend running on http://localhost:${PORT}`);
});
