/* ============================================================================
 * WHAT THIS FILE DOES:
 * This file acts like a postal courier for closed apps. When someone sends a
 * message to a room, this file checks who is NOT actively looking at the chat
 * and sends a high-priority wake-up alert to their Android phone so they see
 * the message notification even if the app is completely closed.
 * ============================================================================ */

const { Expo } = require("expo-server-sdk");
const supabase = require("../config/supabase");

const expo = new Expo();

/**
 * Sends push notifications to all room members who are currently offline
 * or do not have the chat room open on their screen.
 */
async function notifyOfflineParticipants({
  roomId,
  senderName,
  content,
  activeDeviceIds,
}) {
  try {
    // 1. Fetch all registered phones for this room from Supabase
    const { data: participants, error } = await supabase
      .from("room_participants")
      .select("device_id, push_token")
      .eq("room_id", roomId);

    if (error || !participants || participants.length === 0) {
      return;
    }

    // 2. Filter out the sender and anyone currently active inside the room
    const offlineParticipants = participants.filter(
      (p) =>
        !activeDeviceIds.has(p.device_id) && Expo.isExpoPushToken(p.push_token),
    );

    if (offlineParticipants.length === 0) {
      return;
    }

    // 3. Build high-priority Android notification payloads
    const notifications = offlineParticipants.map((participant) => ({
      to: participant.push_token,
      sound: "default",
      priority: "high",
      channelId: "chat-messages", // Matches the Android notification channel we will create in Stage 4
      title: `Room ${roomId} • ${senderName}`,
      body: content.length > 120 ? `${content.slice(0, 117)}...` : content,
      data: {
        roomId,
        senderName,
      },
    }));

    // 4. Send notifications in chunks (Expo SDK best practice)
    const chunks = expo.chunkPushNotifications(notifications);

    for (const chunk of chunks) {
      const ticketChunk = await expo.sendPushNotificationsAsync(chunk);

      // Clean up invalid/uninstalled device tokens automatically
      ticketChunk.forEach(async (ticket, index) => {
        if (
          ticket.status === "error" &&
          ticket.details?.error === "DeviceNotRegistered"
        ) {
          const deadToken = chunk[index].to;
          await supabase
            .from("room_participants")
            .delete()
            .eq("push_token", deadToken);
        }
      });
    }
  } catch (err) {
    console.error("Push notification dispatch error:", err.message);
  }
}

module.exports = { notifyOfflineParticipants };
