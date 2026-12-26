# Smart-Canteen-
<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Smart Canteen

**Smart Canteen** is a practical business-management application for canteens and food-service operations. It supports daily sales entry, menu and ingredient management, expense tracking, inventory-related costs, recipe cost analysis, profit monitoring, reporting, backup, and Google Sheets integration.

## Application Usage

### Main Application

The primary React application provides role-based access for the following users:

- **Owner:** Full access, including backup, restore, audit logs, reports, and configuration
- **Manager:** Access to operational, financial, and analytical features
- **Cashier:** Access to the dashboard, sales entry, food items, and settings

Users can manage:

- Daily sales and item-wise billing
- Food items and menu pricing
- Groceries and LPG cylinders
- Recipes and cost of goods sold
- Operational and administrative expenses
- Profit and loss analysis
- Business reports and data exports
- Google Sheets synchronization
- Database backups and audit records
- Offline sales with automatic synchronization

The interface is responsive and includes PWA support for installation and offline use. An Android application can also be generated using Capacitor, although its API must be deployed separately over HTTPS.

### Local Application

A lightweight Python and PostgreSQL edition is included for small canteens that require an offline, laptop-based system. It supports menu management, sales, expenses, PDF bills, and printable reports without Node.js or Java.

The local application runs privately at `127.0.0.1:8000` and is intended for local use only. It is not a replacement for the complete React application, as it does not currently include authentication, stock counts, recipes, advanced inventory, or smart suggestions.

## Existing Frontend

The frontend is developed using:

- React 19
- TypeScript
- Vite
- Tailwind CSS
- Recharts
- Lucide React
- Firebase Authentication
- Dexie for offline storage
- Capacitor for Android packaging
- PWA capabilities

The interface is organized into dedicated views for the dashboard, sales, food items, groceries, recipes, LPG cylinders, expenses, profit analysis, suggestions, reports, Google Sheets, backup and restore, audit logs, and settings.

## Existing Backend

The primary backend is an Express and TypeScript API with PostgreSQL through Drizzle ORM.

It currently includes:

- Firebase-based user authentication
- Role-based authorization
- PostgreSQL database access
- Business and account configuration
- Daily sales and inventory-related services
- Offline synchronization support
- Backup and export functionality
- API middleware and audit capabilities

The local application uses a separate FastAPI backend with PostgreSQL through `pg8000`. It is designed for simple local operation and direct browser access.

## Recommended Future Development

### Frontend

- Add native Android and iOS authentication instead of browser popup sign-in
- Improve mobile navigation and touch-based workflows
- Add reusable dashboard components and loading/error states
- Implement real-time notifications for low stock and daily targets
- Improve offline conflict resolution and synchronization indicators
- Add advanced data visualization for trends and forecasts
- Provide configurable dashboards for Owner, Manager, and Cashier roles
- Add accessibility improvements and multilingual support
- Develop automated frontend tests and responsive UI tests
- Integrate receipts and printable invoices as standardized PDF templates

### Backend

- Move shared business rules into documented service modules
- Add API versioning and OpenAPI documentation
- Add comprehensive request validation and centralized error handling
- Implement refresh tokens and stronger session management
- Add fine-grained permissions beyond the existing role model
- Introduce database migrations for controlled schema changes
- Add automated backups and scheduled database retention
- Build asynchronous processing for exports and reports
- Add audit records for every sensitive data change
- Implement monitoring, logging, health checks, and API rate limiting
- Add automated integration and database tests
- Secure the local FastAPI application before any network deployment

### Full-Product Roadmap

1. Unify the React and local FastAPI implementations around a consistent API.
2. Complete inventory forecasting and low-stock alerts.
3. Add supplier management and purchase orders.
4. Introduce tax, discount, refund, and invoice workflows.
5. Add multi-branch and multi-tenant business support.
6. Integrate secure payment and POS hardware providers.
7. Deploy monitoring and staging environments.
8. Prepare the application for a controlled production release.

This architecture already establishes a strong foundation for a scalable canteen management platform. The next development stage should focus on security, deployment automation, API standardization, offline reliability, and consolidated data synchronization.

##### OPENING THE APPLICATION #####

# Run the local app without Node.js or Java

The separate [`local-app`](./local-app/README.mdhttp://127.0.0.1:8000/) is a small Python + PostgreSQL version for local canteen records. It uses a simplified interface, stores data in a PostgreSQL database on this laptop, and supports browser print-to-PDF. Android use is through a secure-origin PWA, not a native APK.

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/ed4b3787-183f-4473-8bbe-67042e680f63

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Android app (Capacitor)

The Android app packages the built web interface in a native Android shell. The API
server must still be deployed separately and reachable over HTTPS.

### Prerequisites

- Node.js 20.19+ or 22.12+ and npm
- Android Studio with the Android SDK installed
- A deployed Smart Canteen API URL
- API server configured with `CORS_ALLOWED_ORIGINS=https://localhost`

### Create and open the Android project

1. Install the project dependencies: `npm install`
2. Set `VITE_API_BASE_URL` in `.env.local` to the HTTPS origin of the deployed API
   (for example, `https://canteen-api.example.com`). Do not include an `/api` path.
   Configure the deployed API's `CORS_ALLOWED_ORIGINS` environment variable to include
   `https://localhost` (plus any other trusted app origins you use).
3. Generate the Android project once: `npm run android:add`
4. Build the web app and sync it to Android: `npm run android:sync`
5. Open the project in Android Studio: `npm run android:open`
6. In Android Studio, build and run on an emulator or connected Android device.

After changing web code, rerun `npm run android:sync` before building the Android app.
The application ID is `com.smartcanteen.app`; change it in `capacitor.config.ts`
before publishing if you own a different unique package ID.

The current Google sign-in flow uses Firebase's browser popup. Test it on a real
Android device before release; Android WebViews may block popup-based OAuth, in which
case native Firebase Authentication configuration is needed.
