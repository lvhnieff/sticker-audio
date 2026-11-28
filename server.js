const express = require('express');
const cors = require('cors');
const makeWASocket = require('@whiskeysockets/baileys').default;
const { useMultiFileAuthState, DisconnectReason, delay } = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

let sock = null;
let isConnected = false;
let pairingRequested = false;

async function startWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
  
  sock = makeWASocket({
    auth: state,
    printQRInTerminal: false,
    browser: ['StickerAudio', 'Chrome', '1.0.0']
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;
    
    if (connection === 'close') {
      const shouldReconnect = (lastDisconnect?.error instanceof Boom)?.output?.statusCode !== DisconnectReason.loggedOut;
      console.log('Koneksi terputus. Reconnect:', shouldReconnect);
      isConnected = false;
      if (shouldReconnect) startWhatsApp();
    } else if (connection === 'open') {
      console.log('✅ WhatsApp Terhubung!');
      isConnected = true;
    }
  });

  return sock;
}

// Endpoint: Minta Pairing Code
app.post('/api/pairing', async (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ error: 'Nomor wajib diisi' });

  try {
    if (!sock) await startWhatsApp();
    await delay(1500); // Tunggu socket siap

    if (sock.authState.creds.registered) {
      return res.json({ connected: true, message: 'Sudah tertaut sebelumnya' });
    }

    const code = await sock.requestPairingCode(phone);
    pairingRequested = true;
    console.log(`Kode Pairing (${phone}): ${code}`);
    res.json({ code });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal membuat kode: ' + err.message });
  }
});

// Endpoint: Cek Status
app.get('/api/status', (req, res) => {
  res.json({ connected: isConnected });
});

// Endpoint: Kirim Stiker
app.post('/api/send-sticker', async (req, res) => {
  const { target, base64 } = req.body;
  
  if (!isConnected || !sock) return res.status(400).json({ error: 'WhatsApp belum terhubung' });
  if (!target || !base64) return res.status(400).json({ error: 'Nomor target & stiker wajib diisi' });

  try {
    const buffer = Buffer.from(base64.split(',')[1], 'base64');
    const jid = target.includes('@') ? target : `${target}@s.whatsapp.net`;
    
    await sock.sendMessage(jid, { sticker: buffer });
    res.json({ success: true, message: 'Stiker terkirim ke ' + target });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal kirim: ' + err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server berjalan di port ${PORT}`);
  startWhatsApp();
});