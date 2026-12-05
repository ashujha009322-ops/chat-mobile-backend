/* ============================================================================
 * WHAT THIS FILE DOES:
 * This is the main starting point of the backend server. It turns on the web
 * server, safely handles empty POST requests from the mobile app, connects
 * the instant live-chat system (Socket.io), and activates all room routes.
 * ============================================================================ */

require("dotenv").config();
const fastify = require("fastify")({ logger: true });
const cors = require("@fastify/cors");
const roomRoutes = require("./routes/roomRoutes");
const { initializeSocket } = require("./socket/socketHandler");

const PORT = process.env.PORT || 3000;

async function startServer() {
  try {
    // Allow requests from the React Native mobile app
    await fastify.register(cors, {
      origin: "*",
      methods: ["GET", "POST", "OPTIONS"],
    });

    // Allow POST requests with "Content-Type: application/json" and an empty body
    fastify.addContentTypeParser(
      "application/json",
      { parseAs: "string" },
      (req, body, done) => {
        if (!body || body.trim() === "") {
          return done(null, {});
        }
        try {
          const parsed = JSON.parse(body);
          done(null, parsed);
        } catch (err) {
          err.statusCode = 400;
          done(err, undefined);
        }
      },
    );

    // Health check endpoint
    fastify.get("/health", async () => {
      return { status: "ok", timestamp: new Date().toISOString() };
    });

    // Register room REST API routes under /api
    await fastify.register(roomRoutes, { prefix: "/api" });

    // Attach Socket.io to Fastify's underlying HTTP server
    initializeSocket(fastify.server);

    // Listen on 0.0.0.0 so physical Android phones on your Wi-Fi can reach it
    await fastify.listen({ port: Number(PORT), host: "0.0.0.0" });
    console.log(`Server + Socket.io live on http://0.0.0.0:${PORT}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

startServer();
