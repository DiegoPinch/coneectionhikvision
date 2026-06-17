import { Bot, InputFile, Keyboard } from 'grammy';
import moment from 'moment';

export class TelegramBotService {
    private bot: Bot;
    private groupChatId: number | null = null;
    private adminIds: number[] = [];
    private isReady: boolean = false;

    private onArmCommand?:      () => Promise<string>;
    private onDisarmCommand?:   (pin: string) => Promise<string>;
    private onStatusCommand?:   () => Promise<string>;
    private onSnapshotCommand?: () => Promise<Buffer | null>;

    constructor(token: string, groupChatId: string, adminIdsStr: string) {
        this.groupChatId = groupChatId ? parseInt(groupChatId) : null;
        
        if (adminIdsStr) {
            this.adminIds = adminIdsStr.split(',').map(id => parseInt(id.trim())).filter(id => !isNaN(id));
        }
        
        this.bot = new Bot(token);
        this._setupCommands();
    }

    // ── Registro de callbacks ────────────────────────────────────
    public onArm     (fn: () => Promise<string>)            { this.onArmCommand      = fn; }
    public onDisarm  (fn: (pin: string) => Promise<string>) { this.onDisarmCommand   = fn; }
    public onStatus  (fn: () => Promise<string>)            { this.onStatusCommand   = fn; }
    public onSnapshot(fn: () => Promise<Buffer | null>)     { this.onSnapshotCommand = fn; }

    // ── Iniciar bot ──────────────────────────────────────────────
    public async start() {
        const me = await this.bot.api.getMe();
        this.isReady = true;
        console.log(`[TG] ✅ Bot @${me.username} conectado y listo.`);

        this.bot.start({ onStart: () => {} });

        if (this.groupChatId) {
            await this.sendAlert(this._menuText());
        } else {
            console.warn('[TG] ⚠️  TELEGRAM_GROUP_CHAT_ID no configurado. Alertas automáticas desactivadas.');
            console.warn('[TG]     Escribe /getid en cualquier chat con el bot para obtenerlo.');
        }
    }

    // ── Enviar alerta al grupo (con foto opcional) ───────────────
    public async sendAlert(message: string, imageBuffer?: Buffer) {
        if (!this.isReady || !this.groupChatId) return;
        try {
            if (imageBuffer) {
                await this.bot.api.sendPhoto(
                    this.groupChatId,
                    new InputFile(imageBuffer, 'snapshot.jpg'),
                    { caption: message, parse_mode: 'Markdown' }
                );
            } else {
                await this.bot.api.sendMessage(
                    this.groupChatId,
                    message,
                    { parse_mode: 'Markdown' }
                );
            }
        } catch (err: any) {
            // Fallback: si falla Markdown, enviar texto plano
            try {
                const plain = message.replace(/[*_`[\]]/g, '');
                await this.bot.api.sendMessage(this.groupChatId!, plain);
            } catch (e: any) {
                console.error('[TG] Error enviando alerta:', e.message);
            }
        }
    }

    // ── Setup de comandos ────────────────────────────────────────
    private _setupCommands() {

        this.bot.command(['start', 'ayuda', 'menu'], async (ctx) => {
            await ctx.reply(this._menuText(), { 
                parse_mode: 'Markdown',
                reply_markup: this._getKeyboard()
            });
        });

        // /getid — obtener el ID del chat actual
        this.bot.command('getid', async (ctx) => {
            const id = ctx.chat.id;
            console.log(`[TG] /getid solicitado → ID: ${id}`);
            await ctx.reply(
                `🆔 *ID de este chat:* \`${id}\`\n\nCópialo en tu .env:\n\`TELEGRAM_GROUP_CHAT_ID=${id}\``,
                { parse_mode: 'Markdown' }
            );
        });

        // /estado
        this.bot.command('estado', async (ctx) => {
            if (!this._isAuthorized(ctx)) {
                await ctx.reply('🚫 No tienes permiso para este comando.');
                return;
            }
            const typing = await ctx.reply('⏳ Consultando panel...');
            const result = this.onStatusCommand
                ? await this.onStatusCommand()
                : '⚠️ Módulo ISAPI no configurado.';
            await ctx.reply(result, { parse_mode: 'Markdown' });
        });

        // /foto
        this.bot.command('foto', async (ctx) => {
            if (!this._isAuthorized(ctx)) {
                await ctx.reply('🚫 No tienes permiso para este comando.');
                return;
            }
            await ctx.reply('📷 Obteniendo captura de la cámara...');
            if (!this.onSnapshotCommand) {
                await ctx.reply('⚠️ Módulo de cámara no configurado.');
                return;
            }
            const buffer = await this.onSnapshotCommand();
            if (buffer) {
                await ctx.replyWithPhoto(
                    new InputFile(buffer, 'snapshot.jpg'),
                    { caption: `📷 Captura — ${moment().format('DD/MM/YYYY HH:mm:ss')}` }
                );
            } else {
                await ctx.reply('❌ No se pudo obtener imagen. ¿La cámara está conectada?');
            }
        });

        // /armar
        this.bot.command('armar', async (ctx) => {
            if (!this._isAuthorized(ctx)) {
                await ctx.reply('🚫 No tienes permiso para este comando.');
                return;
            }
            const userName = ctx.from?.first_name || 'Alguien';
            await ctx.reply(`⏳ Enviando comando de armado...`);
            
            const result = this.onArmCommand
                ? await this.onArmCommand()
                : '⚠️ Módulo ISAPI no configurado.';
            
            // Adjuntamos el nombre del usuario a la respuesta
            const finalMessage = `${result}\n👤 _Ejecutado por: ${userName}_`;
            await ctx.reply(finalMessage, { parse_mode: 'Markdown' });
        });

        // /desarmar <PIN>
        this.bot.command('desarmar', async (ctx) => {
            if (!this._isAuthorized(ctx)) {
                await ctx.reply('🚫 No tienes permiso para este comando.');
                return;
            }
            const userName = ctx.from?.first_name || 'Alguien';
            const pin = ctx.match?.trim();
            if (!pin) {
                await ctx.reply('❌ Uso: /desarmar 1234');
                return;
            }
            await ctx.reply(`⏳ Verificando PIN y enviando comando...`);
            
            const result = this.onDisarmCommand
                ? await this.onDisarmCommand(pin)
                : '⚠️ Módulo ISAPI no configurado.';
            
            // Adjuntamos el nombre del usuario a la respuesta
            const finalMessage = `${result}\n👤 _Ejecutado por: ${userName}_`;
            await ctx.reply(finalMessage, { parse_mode: 'Markdown' });
        });

        // Errores internos — solo loguear, no tumbar el servidor
        this.bot.catch((err) => {
            console.error('[TG] Error interno del bot:', err.message);
        });

        // ─── Listeners para los botones del teclado ──────────────────
        this.bot.hears('📊 Estado', async (ctx) => {
            if (!this._isAuthorized(ctx)) return;
            const typing = await ctx.reply('⏳ Consultando panel...');
            const result = this.onStatusCommand ? await this.onStatusCommand() : '⚠️ Módulo no configurado.';
            await ctx.reply(result, { parse_mode: 'Markdown' });
        });

        this.bot.hears('📷 Foto', async (ctx) => {
            if (!this._isAuthorized(ctx)) return;
            await ctx.reply('📷 Obteniendo captura de la cámara...');
            if (!this.onSnapshotCommand) return;
            const buffer = await this.onSnapshotCommand();
            if (buffer) {
                await ctx.replyWithPhoto(new InputFile(buffer, 'snapshot.jpg'));
            } else {
                await ctx.reply('❌ No se pudo obtener imagen.');
            }
        });

        this.bot.hears('🔐 Armar', async (ctx) => {
            if (!this._isAuthorized(ctx)) return;
            const userName = ctx.from?.first_name || 'Alguien';
            await ctx.reply(`⏳ Enviando comando de armado...`);
            const result = this.onArmCommand ? await this.onArmCommand() : '⚠️ Error.';
            await ctx.reply(`${result}\n👤 _Ejecutado por: ${userName}_`, { parse_mode: 'Markdown' });
        });

        this.bot.hears('🔓 Desarmar', async (ctx) => {
            if (!this._isAuthorized(ctx)) return;
            // Para desarmar exigimos el PIN por seguridad, no se puede hacer directo de 1 botón sin estado
            await ctx.reply(
                '🛡️ *Por seguridad, el desarmado requiere tu PIN.*\n\n' +
                'Por favor, escríbelo así:\n`/desarmar 1234`', 
                { parse_mode: 'Markdown' }
            );
        });
    }

    private _getKeyboard() {
        return new Keyboard()
            .text('📊 Estado').text('📷 Foto').row()
            .text('🔐 Armar').text('🔓 Desarmar').row()
            .resized() // Ajusta el tamaño de los botones al celular
            .persistent(); // Mantiene el teclado visible
    }

    private _menuText(): string {
        return (
            `🔐 *Sistema Hikvision AX Hybrid Pro*\n` +
            `✅ Bot conectado: ${moment().format('DD/MM/YYYY HH:mm:ss')}\n\n` +
            `*Comandos disponibles:*\n` +
            `/estado — Estado del panel\n` +
            `/foto — Captura de cámara ahora\n` +
            `/armar — Armar el sistema\n` +
            `/desarmar PIN — Desarmar (requiere PIN)\n` +
            `/getid — ID de este chat\n` +
            `/ayuda — Ver esta lista`
        );
    }

    private _isAuthorized(ctx: any): boolean {
        const chatId = ctx.chat?.id;
        const fromId = ctx.from?.id;

        // 1. Si el mensaje se envió en el grupo oficial, TODOS en el grupo están autorizados
        if (this.groupChatId && chatId === this.groupChatId) {
            return true;
        }

        // 2. Si se envió por privado u otro grupo, verificar si el usuario es un Admin
        if (this.adminIds.length > 0 && fromId) {
            return this.adminIds.includes(fromId);
        }

        // 3. Si no hay grupo ni administradores configurados en .env, permitir a cualquiera (modo pruebas)
        if (!this.groupChatId && this.adminIds.length === 0) {
            return true;
        }

        return false;
    }
}
