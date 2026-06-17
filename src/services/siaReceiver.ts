import dgram from 'dgram';
import moment from 'moment';

// Mapa de códigos SIA conocidos → descripción legible
const SIA_CODES: Record<string, { emoji: string; desc: string; isAlarm: boolean }> = {
    'BA': { emoji: '🚨', desc: 'ALARMA — Intrusión detectada',         isAlarm: true  },
    'TA': { emoji: '⚠️', desc: 'ALARMA — Tamper / Sabotaje del equipo', isAlarm: true  },
    'FA': { emoji: '🔥', desc: 'ALARMA — Detección de fuego',           isAlarm: true  },
    'PA': { emoji: '🆘', desc: 'ALARMA — Pánico / Emergencia',          isAlarm: true  },
    'ZA': { emoji: '📡', desc: 'ALARMA — Zona activada',                isAlarm: true  },
    'CL': { emoji: '🔐', desc: 'Sistema ARMADO',                        isAlarm: false },
    'OP': { emoji: '🔓', desc: 'Sistema DESARMADO',                     isAlarm: false },
    'AC': { emoji: '⚡', desc: 'Alimentación CA restaurada',            isAlarm: false },
    'AT': { emoji: '🔋', desc: 'Fallo en alimentación CA',              isAlarm: false },
    'LB': { emoji: '🪫', desc: 'Batería baja',                          isAlarm: false },
    'BB': { emoji: '🔋', desc: 'Batería restaurada',                    isAlarm: false },
    'NL': { emoji: '🌙', desc: 'Modo nocturno activado',               isAlarm: false },
};

type AlertCallback = (message: string, isAlarm: boolean) => Promise<void>;

export class SIAReceiver {
    private port: number;
    private server: dgram.Socket;
    private onAlert?: AlertCallback;

    constructor(port: number) {
        this.port = port;
        this.server = dgram.createSocket('udp4');
    }

    // Registrar callback para cuando llegue un evento
    public onEvent(fn: AlertCallback) {
        this.onAlert = fn;
    }

    public start() {
        this.server.on('error', (err) => {
            console.error(`[SIA] Error del servidor:\n${err.stack}`);
            this.server.close();
        });

        this.server.on('message', async (msg, rinfo) => {
            const payload = msg.toString().trim();
            console.log(`[SIA] Evento recibido de ${rinfo.address}:${rinfo.port} → "${payload}"`);

            const parsed = this._parseSIA(payload);
            if (parsed && this.onAlert) {
                await this.onAlert(parsed.message, parsed.isAlarm);
            }
        });

        this.server.on('listening', () => {
            const address = this.server.address();
            console.log(`[SIA] Escuchando eventos en UDP puerto ${address.port}`);
        });

        this.server.bind(this.port);
    }

    // ─────────────────────────────────────────────────────────────
    // Parser básico de tramas SIA-DC09
    // Formato típico: |NA|12345|BA00|Z001|  o  [alarm|1234|BA|Z1]
    // ─────────────────────────────────────────────────────────────
    private _parseSIA(raw: string): { message: string; isAlarm: boolean } | null {
        try {
            // Buscar código SIA de 2 letras en mayúsculas dentro del payload
            const codeMatch = raw.match(/[A-Z]{2}/g);
            if (!codeMatch) {
                console.log('[SIA] No se reconoció código en el payload.');
                return null;
            }

            // Buscar número de zona si existe (Ej: Z001, Z1)
            const zoneMatch = raw.match(/Z(\d+)/i);
            const zone = zoneMatch ? `Zona ${parseInt(zoneMatch[1])}` : 'zona desconocida';

            // Buscar el código conocido
            const code = codeMatch.find(c => SIA_CODES[c]);
            if (!code) {
                console.log(`[SIA] Códigos encontrados pero no reconocidos: ${codeMatch.join(', ')}`);
                return {
                    message: `📡 *Evento SIA recibido*\nPayload: \`${raw}\`\nHora: ${moment().format('HH:mm:ss')}`,
                    isAlarm: false,
                };
            }

            const info = SIA_CODES[code];
            const message =
                `${info.emoji} *${info.desc}*\n` +
                `🕐 ${moment().format('DD/MM/YYYY HH:mm:ss')}\n` +
                `📍 ${zone}\n` +
                `🏷️ Código SIA: \`${code}\``;

            return { message, isAlarm: info.isAlarm };
        } catch (e) {
            console.error('[SIA] Error parseando payload:', e);
            return null;
        }
    }
}
