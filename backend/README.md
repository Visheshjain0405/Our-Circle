# Our Circle – Backend API

Authentication and core API service for **Our Circle**, a private space for close friends. Built with Node.js, Express, MongoDB, Mongoose, and plain JavaScript.

> **Architecture Note**: There is **no admin account**, **no admin role**, **no admin dashboard**, and **no admin-only APIs**. User accounts are created directly using the Signup API.

---

## Directory Structure

```text
backend/
├── src/
│   ├── config/
│   │   ├── database.js          # MongoDB connection with Mongoose
│   │   └── env.js               # Centralized environment variable loader
│   ├── controllers/
│   │   ├── auth.controller.js   # Handlers for signup, login, refresh, me, etc.
│   │   └── health.controller.js # Health check handler
│   ├── middleware/
│   │   ├── auth.middleware.js   # Bearer JWT verification & active user loader
│   │   ├── error.middleware.js  # Centralized error & 404 handler
│   │   ├── rateLimiter.middleware.js # Express rate limiters for auth and API
│   │   └── validate.middleware.js # Zod schema validation middleware
│   ├── models/
│   │   ├── user.model.js        # User schema (no role or admin fields)
│   │   └── refreshToken.model.js# Hashed refresh token sessions with TTL
│   ├── routes/
│   │   ├── auth.routes.js       # Auth endpoints routing
│   │   ├── health.routes.js     # Health check routing
│   │   └── index.js             # V1 API router
│   ├── services/
│   │   ├── auth.service.js      # Business logic for auth operations
│   │   └── token.service.js     # Token generation, rotation, and revocation
│   ├── validators/
│   │   └── auth.validator.js    # Zod validation schemas
│   ├── utils/
│   │   ├── appError.js          # Operational error class
│   │   ├── asyncHandler.js      # Async controller wrapper
│   │   ├── hash.js              # Bcrypt & SHA-256 hashing helpers
│   │   └── jwt.js               # JWT signing & verification utilities
│   ├── app.js                   # Express application setup (Helmet, CORS, etc.)
│   └── server.js                # Server entry point with graceful shutdown
├── tests/
│   └── auth.test.js             # Automated tests with Node.js test runner
├── Our_Circle_Auth_API.postman_collection.json # Ready-to-import Postman collection
├── .env.example                 # Example environment variables
├── .env                         # Local environment variables
├── package.json
└── README.md
```

---

## Authentication Endpoints

Base URL: `http://localhost:5050`

| Method | Endpoint | Protection | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Server health status |
| `GET` | `/api/v1/health` | Public | V1 API health status |
| `POST` | `/api/v1/auth/signup` | Public / Rate Limited | Register a new user |
| `POST` | `/api/v1/auth/login` | Public / Rate Limited | Login with email & password |
| `POST` | `/api/v1/auth/refresh` | Public / Rate Limited | Rotate refresh token |
| `POST` | `/api/v1/auth/logout` | Public / Auth | Revoke refresh token session |
| `GET` | `/api/v1/auth/me` | Bearer Token | Get currently authenticated user |
| `PATCH` | `/api/v1/auth/change-password` | Bearer Token | Change password & rotate tokens |

---

## User Model Schema

```javascript
{
  name: String,          // Required, trimmed, 2-50 chars
  email: String,         // Required, unique, trimmed, lowercase
  passwordHash: String,  // Bcrypt hash (excluded from JSON outputs)
  avatar: String,        // Default: null
  isActive: Boolean,     // Default: true
  createdAt: Date,       // Auto timestamp
  updatedAt: Date        // Auto timestamp
}
```

*Strict Rule Enforced: No `role`, `admin`, or `isAdmin` fields exist on the User model.*

---

## Security Features

1. **Helmet**: Secures HTTP response headers against common web vulnerabilities.
2. **CORS**: Configured with origin validation and credentials support.
3. **Rate Limiting**: `express-rate-limit` prevents brute-force attacks on auth routes (30 requests / 15 minutes) and API routes (200 requests / 15 minutes).
4. **Zod Validation**: Validates all incoming request bodies, emails, string lengths, and password differences.
5. **Password Hashing**: `bcryptjs` with salt factor 12.
6. **Hashed Refresh Token Storage**: Only SHA-256 hashes of refresh tokens are stored in MongoDB.
7. **Refresh Token Rotation**: Using a refresh token invalidates it immediately and issues a fresh token pair.
8. **Automatic TTL Index**: Expired refresh tokens are automatically purged by MongoDB.
9. **Centralized Error Handling**: Unified error response structure across all routes.

---

## Setup & Running

### 1. Prerequisites
- Node.js 18+ (tested on Node v24)
- MongoDB instance (local or MongoDB Atlas)

### 2. Configure Environment
Copy `.env.example` to `.env` and set your MongoDB URI:

```bash
cp .env.example .env
```

```env
PORT=5050
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/our_circle
JWT_ACCESS_SECRET=your_jwt_access_secret_here
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_SECRET=your_jwt_refresh_secret_here
JWT_REFRESH_EXPIRES_IN=7d
CORS_ORIGIN=*
```

### 3. Run Development Server
```bash
npm run dev
```

### 4. Run Automated Tests
```bash
npm test
```

---

## Postman Collection

A complete Postman collection is included in:
`backend/Our_Circle_Auth_API.postman_collection.json`

### Importing into Postman:
1. Open Postman.
2. Click **Import** and select `backend/Our_Circle_Auth_API.postman_collection.json`.
3. The collection includes collection variables (`baseUrl`, `accessToken`, `refreshToken`, `sampleEmail`, `samplePassword`).
4. Execute **1. Signup** or **2. Login** – the test scripts automatically store `accessToken` and `refreshToken` into collection variables for subsequent requests (`GET /me`, `POST /refresh`, `PATCH /change-password`, `POST /logout`).
