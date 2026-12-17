// ส่งข้อความแจ้งเตือนเข้า Telegram (ถ้าส่งไม่ได้จะแค่ log ไม่ทำให้ job ล้ม)
export async function notify(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    console.warn("[telegram] ยังไม่ได้ตั้งค่า:", text);
    return;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    });
    if (!res.ok) console.error("[telegram] error", res.status, await res.text());
  } catch (e) {
    console.error("[telegram] failed", e);
  }
}