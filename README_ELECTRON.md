# Bilbao POS - Native Desktop App

This project is now configured to be built as a native desktop application for **Windows** and **Linux** using **Electron**.

## Prerequisites

-   [Node.js](https://nodejs.org/) installed on your machine.
-   [Git](https://git-scm.com/) to clone the repository.

## How to Run Locally (Development)

1.  **Clone the repository** (or download the source code).
2.  **Install dependencies**:
    ```bash
    npm install
    ```
3.  **Run in Electron development mode**:
    ```bash
    npm run electron:dev
    ```
    This will start the Express server and the Electron window simultaneously.

## How to Build for Windows/Linux

To create a standalone installer or executable:

1.  **Build the application**:
    ```bash
    npm run electron:build
    ```
2.  The installers will be generated in the `dist-electron/` folder:
    -   **Windows**: `.exe` (NSIS installer)
    -   **Linux**: `.AppImage`

## Important Notes

-   **Native Modules**: This app uses `better-sqlite3`. When building for Electron, `electron-builder` will automatically attempt to rebuild this native module for the target platform.
-   **Database**: The SQLite database (`pos.db`) will be created in the application's root directory. For a truly "native" feel, you might want to modify `server.ts` to store the database in the user's data directory (e.g., using `app.getPath('userData')` in Electron).
-   **Silent Printing**: The "silent" printing feature works best in Electron as it can be configured with `--kiosk-printing` or handled via the main process for even more control.
