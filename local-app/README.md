# Smart Canteen Local

A small, local-first canteen record keeper. It stores menu items, sales, and expenses in PostgreSQL on this laptop. It has no stock counts, preparation costs, recipes, or smart suggestions. Bills and reports use the browser's **Print / Save as PDF** option.

The interface uses plain HTML, CSS, and JavaScript. Running it does not require Node.js or Java. Android use is through a browser-installable PWA, not a native APK.

## Requirements

- Python 3.10 or later
- PostgreSQL running on this laptop, with an empty database created for this app
- Python package installation access for the first setup

## Set up PostgreSQL

In the PostgreSQL SQL shell, create a database and a dedicated user. Replace the sample password with your own:

```sql
CREATE USER canteen_local WITH PASSWORD 'choose-a-local-password';
CREATE DATABASE canteen_local OWNER canteen_local;
```

The app creates its tables the first time it starts. Keep the database on this laptop and do not expose the app or PostgreSQL port to the public internet.

## Start the app (PowerShell)

From the `local-app` folder:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:DATABASE_URL = "postgresql://canteen_local:choose-a-local-password@127.0.0.1:5432/canteen_local"
python -m uvicorn app:app --host 127.0.0.1 --port 8000

```

Open <http://127.0.0.1:8000> on the laptop. The app binds to the laptop only; it is not exposed to other devices by default. Records are stored in PostgreSQL, so keep regular database backups.

## Android

The layout works on Android browsers. To install it as a PWA, the browser must reach the app through a secure HTTPS origin. `http://127.0.0.1` on the laptop is not the same as `localhost` on an Android phone, and plain HTTP over Wi-Fi is not a secure PWA origin. Set up a private, trusted HTTPS connection to the laptop before installing on a phone. Do not bind this unauthenticated app to all network interfaces or expose it to an untrusted network.

## Bills and reports

After saving a sale, the bill print dialog opens. Use **Save as PDF** in the print dialog. Reports have a **Print / Save PDF** button. Printer/PDF availability depends on the browser and operating system.
