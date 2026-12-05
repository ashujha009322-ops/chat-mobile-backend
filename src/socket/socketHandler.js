/* ============================================================================
 * WHAT THIS FILE DOES:
 * This file manages the live, instant walkie-talkie connection (Socket.io)
 * between phones in the same chat room. When a user types and hits send, this
 * file saves the message to the database, delivers it immediately to anyone
 * currently in the room, and triggers background phone alerts for everyone else.
 * ============================================================================ */

const { Server } = require("socket.io");
const supabase = require("../config/supabase");
const { notifyOfflineParticipants } = require("../services/pushService");

function initializeSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"],
    },
    pingTimeout: 20000,
    pingInterval: 10000,
  });

  io.on("connection", (socket) => {
    console.log(`Socket connected: ${socket.id}`);

    // 1. USER JOINS A SPECIFIC CHAT ROOM
    socket.on("join_room", ({ roomId, deviceId, senderName }) => {
      if (!roomId || !deviceId) return;

      const cleanRoomId = roomId.trim().toUpperCase();

      // Leave any previous room this socket was attached to
      if (socket.data.roomId && socket.data.roomId !== cleanRoomId) {
        socket.leave(socket.data.roomId);
      }

      socket.join(cleanRoomId);
      socket.data.roomId = cleanRoomId;
      socket.data.deviceId = deviceId;
      socket.data.senderName = senderName || "Guest";

      console.log(`Device ${deviceId} joined room ${cleanRoomId}`);
    });

    // 2. USER SENDS A TEXT MESSAGE
    socket.on("send_message", async (payload, callback) => {
      try {
        const { roomId, senderName, senderDeviceId, content } = payload || {};
        const cleanRoomId = (roomId || "").trim().toUpperCase();
        const trimmedContent = (content || "").trim();

        if (!cleanRoomId || !senderDeviceId || !trimmedContent) {
          if (callback)
            callback({ ok: false, error: "Invalid message payload." });
          return;
        }

        // Save the message permanently in Supabase
        const { data: savedMessage, error } = await supabase
          .from("messages")
          .insert([
            {
              room_id: cleanRoomId,
              sender_name: (senderName || "Guest").trim(),
              sender_device_id: senderDeviceId,
              content: trimmedContent,
            },
          ])
          .select()
          .single();

        if (error || !savedMessage) {
          console.error("Supabase message insert error:", error);
          if (callback)
            callback({ ok: false, error: "Failed to save message." });
          return;
        }

        // Broadcast instantly to everyone currently viewing this room
        io.to(cleanRoomId).emit("receive_message", savedMessage);

        // Acknowledge successful delivery back to the sender
        if (callback) callback({ ok: true, message: savedMessage });

        // Find all devices currently open inside this room so we don't double-notify them
        const activeSockets = await io.in(cleanRoomId).fetchSockets();
        const activeDeviceIds = new Set([senderDeviceId]);
        activeSockets.forEach((s) => {
          if (s.data?.deviceId) {
            activeDeviceIds.add(s.data.deviceId);
          }
        });

        // Trigger background push alerts for room members whose app is closed/minimized
        notifyOfflineParticipants({
          roomId: cleanRoomId,
          senderName: savedMessage.sender_name,
          content: savedMessage.content,
          activeDeviceIds,
        });
      } catch (err) {
        console.error("send_message handler error:", err);
        if (callback)
          callback({ ok: false, error: "Server error sending message." });
      }
    });

    // 3. USER LEAVES ROOM OR CLOSES APP
    socket.on("leave_room", () => {
      if (socket.data.roomId) {
        socket.leave(socket.data.roomId);
        socket.data.roomId = null;
      }
    });

    socket.on("disconnect", () => {
      console.log(`Socket disconnected: ${socket.id}`);
    });
  });

  return io;
}

module.exports = { initializeSocket };
