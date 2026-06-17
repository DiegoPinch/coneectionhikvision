import express from 'express';
import dotenv from 'dotenv';
import moment from 'moment';
import { ISAPIClient }      from './services/isapiClient';
import { SIAReceiver }      from './services/siaReceiver';
import { TelegramBotService } from './services/telegramBot';
import { createApiRouter }  from './routes/api';

// ─── Cargar variables de entorno ────────────────────────────────
dotenv.config();

const PORT              = process.env.PORT                  || '3000';
const SIA_PORT          = parseInt(process.env.SIA_PORT     || '8000', 10);
const PANEL_IP          = process.env.PANEL_IP              || '127.0.0.1';
const PANEL_PORT        = process.env.PANEL_PORT            || '80';
const PANEL_USER        = process.env.PANEL_USER            || 'admin';
const PANEL_PASS        = process.env.PANEL_PASSWORD        || 'password';
const CAM_CH            = process.env.CAM_CHANNEL_ID        || '101';
const DISARM_PIN        = process.env.DISARM_PIN            || '1234';
const TG_TOKEN          = process.env.TELEGRAM_BOT_TOKEN    || '';
const TG_GROUP          = process.env.TELEGRAM_GROUP_CHAT_ID|| '';
const TG_ADMIN          = process.env.TELEGRAM_ADMIN_ID     || '';

// ─── Validar token de Telegram ──────────────────────────────────
if (!TG_TOKEN) {
    console.error('❌ ERROR: TELEGRAM_BOT_TOKEN no está configurado en .env');
    console.error('   Habla con @BotFather en Telegram y crea un bot para obtener el token.');
    process.exit(1);
}

// ─── Inicializar módulos ────────────────────────────────────────
const isapiClient = new ISAPIClient(PANEL_IP, PANEL_PORT, PANEL_USER, PANEL_PASS);
const siaReceiver = new SIAReceiver(SIA_PORT);
const tgBot       = new TelegramBotService(TG_TOKEN, TG_GROUP, TG_ADMIN);

// ─── Conectar Telegram Bot con ISAPI ───────────────────────────
tgBot.onStatus(async () => {
    return await isapiClient.getSystemStatus();
});

tgBot.onSnapshot(async () => {
    return await isapiClient.getSnapshot(CAM_CH);
});

tgBot.onArm(async () => {
    return await isapiClient.arm();
});

tgBot.onDisarm(async (pin: string) => {
    return await isapiClient.disarm(pin, DISARM_PIN);
});

// ─── Conectar SIA Receiver con Telegram ────────────────────────
siaReceiver.onEvent(async (message: string, isAlarm: boolean) => {
    console.log(`[SIA→TG] Reenviando evento a Telegram (alarma: ${isAlarm})`);

    if (isAlarm) {
        console.log('[SIA→TG] Obteniendo snapshot de cámara...');
        const snapshot = await isapiClient.getSnapshot(CAM_CH);
        await tgBot.sendAlert(message, snapshot ?? undefined);
    } else {
        await tgBot.sendAlert(message);
    }
});

// ─── Express API ────────────────────────────────────────────────
const app = express();
app.use(express.json());
app.use('/api', createApiRouter(isapiClient));

// ─── Arrancar todo ───────────────────────────────────────────────
siaReceiver.start();

// El bot de Telegram se inicia por separado para que un token inválido
// no tumbe el servidor SIA ni la API REST
tgBot.start().catch((err: any) => {
    if (err?.error_code === 401) {
        console.error('\n❌ [TG] TOKEN INVÁLIDO — El bot de Telegram no pudo conectarse.');
        console.error('   👉 Ve a Telegram → @BotFather → /newbot → copia el token');
        console.error('   👉 Pégalo en el archivo .env como TELEGRAM_BOT_TOKEN=TU_TOKEN\n');
    } else {
        console.error('[TG] Error al iniciar bot:', err.message);
    }
    console.log('[INFO] El servidor SIA y la API REST siguen activos.\n');
});

app.listen(PORT, () => {
    console.log(`\n╔══════════════════════════════════════════════╗`);
    console.log(`║   🔐 Hikvision AX Hybrid Pro — Backend      ║`);
    console.log(`╠══════════════════════════════════════════════╣`);
    console.log(`║  API Web:    http://localhost:${PORT}           ║`);
    console.log(`║  Panel:      http://${PANEL_IP}:${PANEL_PORT}   ║`);
    console.log(`║  SIA UDP:    puerto ${SIA_PORT}                 ║`);
    console.log(`║  Telegram:   ✅ Activo                        ║`);
    console.log(`╚══════════════════════════════════════════════╝\n`);
    console.log(`[INFO] Iniciado el ${moment().format('DD/MM/YYYY HH:mm:ss')}`);
});
