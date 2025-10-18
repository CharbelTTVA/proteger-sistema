
# Fundación Proteger - Sistema completo (Node.js + SQLite)

**Usuario inicial:** `admin` / `1234`  
**Arranque rápido:**

```bash
# 1) Instalar dependencias
npm install

# 2) Ejecutar en la PC (puerto 3000)
npm start
```

Abrí el navegador en: http://localhost:3000

## Estructura

- `server.js` – Backend Express + SQLite (CRUD, login, export CSV, uploads)
- `public/` – Frontend HTML/JS/CSS + PWA
- `data/` – Base de datos SQLite (`proteger.db`) se genera automáticamente
- `uploads/` – Archivos subidos (facturas, fotos)

## Módulos

- **Pacientes**: nombre, edad, dirección, fecha de nacimiento, nacionalidad.
- **Historia Clínica**: fecha, profesional, diagnóstico, tratamiento, notas, adjuntos.
- **Turnos**: día, fecha, hora, nota, estado (scheduled/done/cancelled).
- **Inventario**: foto (archivo), nombre, descripción, cantidad, movimiento (entrada/salida).
- **Gastos**: ingresos/egresos con foto de factura (desde celular).
- **Libro Diario**: calculado automáticamente por fecha (ingresos-egresos).
- **Libro Balance**: calculado por año.

## Exportaciones

- CSV: `/api/export/patients.csv`, `/api/export/expenses.csv`, `/api/export/inventory.csv`, `/api/export/appointments.csv`

## Notas

- Pie de página: *"Sistema desarrollado por Charbel Saravia"*.
- PWA: `manifest.json` y `sw.js` para instalar como app.
- Diseño: Verde cannabis, modo oscuro, simple y rápido.
- Seguridad básica con sesiones (para uso local/LAN). Para Internet pública, agregar HTTPS, usuarios adicionales y cifrado de contraseñas.
