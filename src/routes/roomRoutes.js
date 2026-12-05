/* ============================================================================
 * WHAT THIS FILE DOES:
 * This file handles the standard web requests for chat rooms. Specifically, it:
 * 1. Creates a new chat room and generates a short, easy-to-share 6-letter code.
 * 2. Checks if a room code is valid when someone tries to join, and loads past messages.
 * 3. Saves a user's phone notification address so we can alert them when the app is closed.
 * ============================================================================ */

const crypto = require("crypto");
const supabase = require("../config/supabase");

// Helper: Generates a 6-character code (excludes confusing characters like 0, O, 1, I)
function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

async function roomRoutes(fastify) {
  // 1. CREATE A NEW ROOM
  fastify.post("/rooms", async (request, reply) => {
    let attempts = 0;

    while (attempts < 5) {
      const roomId = generateRoomCode();
      const { data, error } = await supabase
        .from("rooms")
        .insert([{ id: roomId }])
        .select()
        .single();

      if (!error && data) {
        return reply.code(201).send({ roomId: data.id });
      }

      // If code already exists (error 23505), loop and try a new code
      if (error && error.code !== "23505") {
        request.log.error(error);
        return reply.code(500).send({ error: "Failed to create chat room." });
      }
      attempts++;
    }

    return reply
      .code(500)
      .send({ error: "Could not generate a unique room code." });
  });

  // 2. VERIFY ROOM & FETCH RECENT MESSAGE HISTORY
  fastify.get("/rooms/:roomId", async (request, reply) => {
    const roomId = (request.params.roomId || "").trim().toUpperCase();

    // Check if the room exists
    const { data: room, error: roomError } = await supabase
      .from("rooms")
      .select("id, created_at")
      .eq("id", roomId)
      .single();

    if (roomError || !room) {
      return reply
        .code(404)
        .send({ error: "Room not found. Check the Room ID and try again." });
    }

    // Load the last 50 messages for context when a user joins
    const { data: messages, error: msgError } = await supabase
      .from("messages")
      .select("id, room_id, sender_name, sender_device_id, content, created_at")
      .eq("room_id", roomId)
      .order("created_at", { ascending: true })
      .limit(50);

    if (msgError) {
      request.log.error(msgError);
      return reply.code(500).send({ error: "Failed to load chat history." });
    }

    return reply.send({
      roomId: room.id,
      messages: messages || [],
    });
  });

  // 3. REGISTER PHONE PUSH TOKEN FOR BACKGROUND NOTIFICATIONS
  fastify.post("/rooms/:roomId/register-device", async (request, reply) => {
    const roomId = (request.params.roomId || "").trim().toUpperCase();
    const { deviceId, pushToken } = request.body || {};

    if (!deviceId || !pushToken) {
      return reply
        .code(400)
        .send({ error: "deviceId and pushToken are required." });
    }

    const { error } = await supabase.from("room_participants").upsert(
      {
        room_id: roomId,
        device_id: deviceId,
        push_token: pushToken,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "room_id,device_id" },
    );

    if (error) {
      request.log.error(error);
      return reply
        .code(500)
        .send({ error: "Failed to register device for notifications." });
    }

    return reply.send({ success: true });
  });
}

module.exports = roomRoutes;
