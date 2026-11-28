# Our Circle

A private iOS application built exclusively for four close friends.

## Project Overview

Our Circle provides a private, shared space for four friends with real-time interactions, memories, and shared experiences. This repository contains both the client application and backend API services.

---

## Technology Stack

### Frontend
- **Framework**: React Native (via [Expo SDK 58](https://expo.dev/))
- **Navigation**: Expo Router (file-based routing via `app/`)
- **Styling**: NativeWind v4 + Tailwind CSS v3.4 (with centralized design tokens)
- **Language**: JavaScript (ES6+, JSX) — TypeScript-free
- **Application Name**: Our Circle
- **iOS Bundle Identifier**: `com.ourcircle.app`
- **App Scheme**: `ourcircle`

### Backend
- **Runtime**: Node.js (v20+)
- **Framework**: Express.js
- **Database**: MongoDB with Mongoose
- **Authentication**: JWT access tokens, refresh tokens with secure rotation & SHA-256 storage
- **Security**: Helmet, CORS, express-rate-limit, Zod validation, bcryptjs password hashing
- **Development Tooling**: nodemon
- **Architecture**: Modular structure (config, controllers, middleware, models, routes, services, validators, utils) with centralized error handling

---

## Project Directory Structure

```text
our-circle/
├── .gitignore
├── README.md
├── docs/
├── frontend/
│   ├── .gitignore
│   ├── app.json
│   ├── assets/
│   ├── babel.config.js
│   ├── global.css
│   ├── metro.config.js
│   ├── package.json
│   ├── package-lock.json
│   ├── tailwind.config.js
│   ├── app/
│   │   ├── _layout.js
│   │   ├── index.js
│   │   ├── login.js
│   │   └── home.js
│   └── src/
│       ├── components/
│       │   ├── AppText.js
│       │   ├── Avatar.js
│       │   ├── Button.js
│       │   ├── Card.js
│       │   ├── Input.js
│       │   ├── ScreenContainer.js
│       │   ├── SectionHeader.js
│       │   └── index.js
│       └── theme/
│           ├── index.js
│           └── tokens.js
└── backend/
    ├── .env.example
    ├── .gitignore
    ├── package.json
    ├── package-lock.json
    └── src/
        ├── app.js
        ├── server.js
        ├── config/
        ├── controllers/
        │   └── health.controller.js
        ├── middleware/
        │   └── error.middleware.js
        ├── models/
        ├── routes/
        │   └── health.routes.js
        ├── services/
        └── utils/
```

---

## Getting Started

### Prerequisites
- Node.js (v20 or higher recommended)
- npm (v10 or higher)
- iOS Simulator (macOS / Xcode) or Expo Go on a physical device

---

### Backend Setup & Run Commands

1. **Navigate to the backend directory:**
   ```bash
   cd backend
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   *(Note: Default port is set to `5050` to avoid conflict with macOS AirPlay Receiver on port 5000)*

4. **Start the backend server:**
   - **Development mode** (with nodemon auto-reload):
     ```bash
     npm run dev
     ```
   - **Production mode**:
     ```bash
     npm start
     ```

5. **Verify API health:**
   ```bash
   curl http://localhost:5050/api/health
   ```
   Expected response:
   ```json
   {
     "success": true,
     "message": "Our Circle API is running"
   }
   ```

---

### Frontend Setup & Run Commands

1. **Navigate to the frontend directory:**
   ```bash
   cd frontend
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Start the Expo development server:**
   ```bash
   npm start
   ```

4. **Platform-specific targets:**
   - **iOS Simulator:**
     ```bash
     npm run ios
     ```
   - **Android Emulator:**
     ```bash
     npm run android
     ```
   - **Web preview:**
     ```bash
     npm run web
     ```

---

## Health Check API

| Method | Endpoint | Description | Sample Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Service health status check | `{"success": true, "message": "Our Circle API is running"}` |
