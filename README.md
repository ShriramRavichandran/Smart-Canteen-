# Smart Canteen

Smart Canteen helps canteen owners and staff record sales, manage menu and ingredient costs, and review business performance. This repository contains **two related but separate editions**:

| Edition | Best for | Interface and server | Data storage |
| --- | --- | --- | --- |
| **AI Studio application** | A multi-role canteen management workspace with inventory and financial tools | React, TypeScript, and an Express API | PostgreSQL, with Firebase authentication |
| **Smart Canteen Local** | A simpler, single-location record keeper running on one laptop | Plain HTML, CSS, JavaScript, and FastAPI | PostgreSQL on the local machine |

These editions have different feature sets and backends. Data entered in one edition does not automatically appear in the other.

## AI Studio application

The full application is available in [Google AI Studio](https://ai.studio/apps/ed4b3787-183f-4473-8bbe-67042e680f63). It is designed for canteen owners, managers, and cashiers who need to coordinate daily sales and operating information.

### User roles

- **Owner:** Manages the business workspace and team, and can access owner-only backup and restore functions.
- **Manager:** Works with sales, products, ingredients, recipes, expenses, reporting, and business analysis.
- **Cashier:** Uses the dashboard and sales workflow, with access to the menu and basic settings.

The app signs users in with Firebase Authentication. Available screens and server operations are restricted by role.

### Main features

- **Dashboard:** Review business performance, select a reporting period, and see best-selling and slow-moving products and low-stock alerts.
- **Daily Sales:** Record a daily closing or cashier shift, select products and quantities, review totals, and inspect previous sales. Sales can be queued on the device when the network is unavailable.
- **Food Items:** Maintain the canteen menu, selling prices, preparation costs, product stock, supplier details, active status, and price history.
- **Groceries:** Record ingredient purchases, suppliers, expiry dates, stock adjustments, minimum-stock levels, and stock movement history.
- **Recipes & COGS:** Link ingredients to products and calculate preparation costs from recipe quantities.
- **LPG Cylinders:** Record cylinder purchases and usage. Cylinder records are reflected in expenses to help avoid leaving LPG costs out of monthly analysis.
- **Expenses:** Record and review operating expenses.
- **Profit & Loss:** Review monthly revenue, costs, and expenses, with product-level profitability analysis.
- **Smart Suggestions:** Review suggested snack products, estimated costs and margins, and ingredient overlap with current inventory.
- **Reports & Export:** Generate date-filtered reports and export business data.
- **Google Sheets:** Connect a spreadsheet and export or synchronize supported business data.
- **Backup & Restore:** Owners can download a business backup and restore data from a supported backup file.
- **Activity & Audit Log:** Review recorded business activity.
- **Settings:** Manage business profile and staff access where permitted by role.

### Sales while offline

The full app caches the product menu and stores pending sales in the browser's local IndexedDB database. When connectivity returns, queued sales can synchronize with the API. The app displays offline, pending, syncing, and failed states.

Offline mode is limited: it is intended for sales entry using a previously cached menu, not for managing every section without a connection. Keep the app open or return online to sync queued records, and review any failed sync indicators.

### About Smart Suggestions

The current Smart Suggestions feature is a catalogue- and rule-based estimate that considers recorded sales, menu items, and available ingredients. It is not a conversational AI assistant or a guarantee of demand or profit. Treat estimated demand, prices, and returns as planning guidance and validate them against actual operating results.

### Frontend and backend

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Recharts, and Lucide icons.
- **Authentication:** Firebase Authentication, with server-side role checks.
- **API:** Express and TypeScript, with request validation.
- **Database:** PostgreSQL accessed with Drizzle ORM.
- **Offline and installable use:** Dexie/IndexedDB, PWA support, and Capacitor for Android packaging.

## Smart Canteen Local

The Local edition is a smaller canteen record keeper intended to run on one laptop. It is useful when the main requirements are menu maintenance, sales and expense records, and printable summaries without setting up the React application.

### What you can do

- **Overview:** See today's recorded sales revenue, expenses, sales count, and revenue after recorded expenses, along with recent sales.
- **Sales:** Create itemized sales by selecting menu items and quantities. The app calculates the total, keeps a dated sales history, and can print a bill or save it as a PDF through the browser.
- **Menu Items:** Add and edit menu items with a name, category, and selling price. Archive items that should no longer appear in sales.
- **Expenses:** Record expenses with a date, name, optional category, amount, and note. Review them over a selected date range.
- **Reports:** View sales and expense totals for a date range and print the report or save it as a PDF.

The Local edition **does not currently provide** user accounts, staff roles, ingredient stock tracking, recipes, cost-of-goods calculations, smart suggestions, or synchronization with the AI Studio edition. Its “after expenses” figure is sales revenue minus recorded expenses; it does not include ingredient or preparation costs.

### Local edition technology and security

The interface uses plain HTML, CSS, and JavaScript. A Python FastAPI server provides the API, and PostgreSQL stores the records on the laptop. It does not require Node.js or Java.

By default, the server binds to `127.0.0.1:8000`, so it is available on that laptop only. This edition has no sign-in feature: do not expose it or its PostgreSQL database to the public internet or an untrusted network. See the [Local edition setup and operating guide](./local-app/README.md) for database setup, launch instructions, Android browser/PWA notes, and printing details.

## Getting started

### Run the AI Studio application locally

**Requirements:** Node.js and access to the required Firebase and PostgreSQL configuration for your environment.

1. Install dependencies:
   ```sh
   npm install
   ```
2. Configure the required Firebase and PostgreSQL settings using your local environment or the secret-management facilities provided by your deployment environment. The server reads PostgreSQL settings from `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, and `SQL_DB_NAME`.
3. Start the development server:
   ```sh
   npm run dev
   ```

Never commit real passwords, API keys, service-account credentials, or other private configuration. Keep local environment files out of Git; use placeholders in example files.

### Run Smart Canteen Local

Follow the [Local edition setup guide](./local-app/README.md). In brief, it requires Python 3.10 or later and a local PostgreSQL database. The guide includes PowerShell commands and the `DATABASE_URL` configuration.

## Android and PWA

The AI Studio frontend can be packaged as an Android app with Capacitor. The API still needs to be deployed separately over HTTPS, and the Android app must be configured to use that API. From the project directory:

```sh
npm install
npm run android:add
npm run android:sync
npm run android:open
```

Before building, set `VITE_API_BASE_URL` to the HTTPS origin of the deployed API and configure its `CORS_ALLOWED_ORIGINS` to include `https://localhost`. After web-code changes, run `npm run android:sync` again. The current Google sign-in uses a browser popup; test authentication on a real device before release, because Android WebViews may block popup-based OAuth.

The Local edition is a browser-installable PWA, not a native APK. Installing it on a phone requires a secure HTTPS origin and a private, trusted connection to the laptop. See the [Local edition guide](./local-app/README.md#android).

## Screenshots for complete documentation

Create a `docs/screenshots/` folder and capture the application with realistic but fictional sample data. The following set gives readers a useful overview without exposing real business or account information:

| Suggested filename | Edition | What the screenshot should explain |
| --- | --- | --- |
| `ai-studio-dashboard.png` | AI Studio | Dashboard cards, date filters, best/slow-moving products, and stock alerts. |
| `ai-studio-daily-sales.png` | AI Studio | Product selection, quantities, totals, and the sales history. |
| `ai-studio-offline-sales.png` | AI Studio | The offline indicator and queued-sales status, using a safe test account. |
| `ai-studio-menu-and-stock.png` | AI Studio | Product prices, costs, stock levels, and low-stock context. |
| `ai-studio-groceries-and-recipes.png` | AI Studio | Ingredient purchases, stock, and how a recipe connects ingredients to a product. |
| `ai-studio-profit-analysis.png` | AI Studio | Monthly profit analysis and product profitability. |
| `ai-studio-smart-suggestions.png` | AI Studio | Example suggestions and their estimated figures; label these as estimates in the caption. |
| `ai-studio-reports-and-export.png` | AI Studio | Report filters and export options, with private data hidden. |
| `local-overview.png` | Local | Today's summary and recent sales. |
| `local-record-sale.png` | Local | Adding menu items and quantities before saving a sale. |
| `local-menu-and-expenses.png` | Local | Menu editing and the expense list or entry form. |
| `local-printable-report.png` | Local | A date-filtered report or the browser's print preview. |

For each image, add a short caption explaining the screen and workflow. Use consistent desktop dimensions for desktop screenshots, and add separate mobile screenshots only where the layout or task differs. Before publishing, remove or obscure personal names, email addresses, phone numbers, real sales figures, customer details, database credentials, API keys, tokens, and browser notifications. Do not include an active sign-in or account recovery screen.

Once captured, embed the images in this README near the matching feature description. For example:

```md
![AI Studio dashboard showing the overview and stock alerts](docs/screenshots/ai-studio-dashboard.png)
```

## Development and deployment notes

- The AI Studio application and Local edition use separate databases and APIs.
- The AI Studio frontend can be built with `npm run build`; `npm run lint` runs the TypeScript check.
- Deploy the full app's API over HTTPS before using the Android package outside local development.
- Back up PostgreSQL data regularly. A downloaded application backup is not a substitute for protecting the database and deployment credentials.
- Before production use, verify authentication, role permissions, database backups, environment secrets, and offline-sync behavior in the target environment.
