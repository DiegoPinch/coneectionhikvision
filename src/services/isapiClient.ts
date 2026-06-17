import axios, { AxiosResponse } from 'axios';
import crypto from 'crypto';

export class ISAPIClient {
    private baseUrl: string;
    private user: string;
    private pass: string;
    private ncount: number = 0;

    constructor(ip: string, port: string, user: string, pass: string) {
        this.baseUrl = `http://${ip}:${port}`;
        this.user = user;
        this.pass = pass;
    }

    // ─────────────────────────────────────────────────────────────
    // GET genérico con Digest Auth (responde texto/XML)
    // ─────────────────────────────────────────────────────────────
    public async get(endpoint: string, responseType: 'json' | 'text' | 'arraybuffer' = 'text'): Promise<AxiosResponse> {
        const url = `${this.baseUrl}${endpoint}`;
        try {
            const res = await axios.get(url, { timeout: 5000, responseType });
            return res;
        } catch (error: any) {
            if (error.response && error.response.status === 401) {
                const authHeader = error.response.headers['www-authenticate'];
                if (authHeader && authHeader.includes('Digest')) {
                    const authStr = this.buildDigestHeader(authHeader, 'GET', endpoint);
                    return axios.get(url, {
                        headers: { 'Authorization': authStr },
                        timeout: 8000,
                        responseType,
                    });
                }
            }
            throw error;
        }
    }

    // ─────────────────────────────────────────────────────────────
    // PUT con Digest Auth (para arm/disarm)
    // ─────────────────────────────────────────────────────────────
    public async put(uri: string, body: string, contentType: string = 'application/xml') {
        try {
            return await axios.put(`${this.baseUrl}${uri}`, body, {
                timeout: 5000,
                headers: { 'Content-Type': contentType }
            });
        } catch (error: any) {
            if (error.response && error.response.status === 401) {
                const authHeader = error.response.headers['www-authenticate'];
                if (!authHeader) throw new Error('No www-authenticate header received from panel');
                
                const digest = this.buildDigestHeader(authHeader, 'PUT', uri);
                return await axios.put(`${this.baseUrl}${uri}`, body, {
                    headers: { 'Authorization': digest, 'Content-Type': contentType },
                    timeout: 5000
                });
            }
            throw error;
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Obtener snapshot JPEG de la cámara como Buffer
    // channelId: 101 = primer canal, 201 = segundo, etc.
    // ─────────────────────────────────────────────────────────────
    public async getSnapshot(channelId: string = '101'): Promise<Buffer | null> {
        try {
            const res = await this.get(`/ISAPI/Streaming/channels/${channelId}/picture`, 'arraybuffer');
            return Buffer.from(res.data);
        } catch (error: any) {
            console.error(`[ISAPI] Error al obtener snapshot (canal ${channelId}):`, error.message);
            return null;
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Consultar estado general del panel
    // ─────────────────────────────────────────────────────────────
    public async getSystemStatus(): Promise<string> {
        try {
            // El modelo DS-PHA responde su estado en formato JSON en esta ruta
            const res = await this.get('/ISAPI/SecurityCP/status/subSystems');
            let data = res.data;
            
            // Hikvision a veces devuelve JSON pero con un Content-Type que hace que axios lo deje como string
            if (typeof data === 'string') {
                try {
                    data = JSON.parse(data);
                } catch (e) {
                    // ignorar
                }
            }
            
            if (data && data.SubSysList && Array.isArray(data.SubSysList)) {
                let statusMsg = '📊 *Estado del Panel Hikvision*\n\n';
                
                // Filtramos las áreas que están habilitadas
                const activeAreas = data.SubSysList.filter((item: any) => item.SubSys.enabled === true);
                
                if (activeAreas.length === 0) {
                    statusMsg += '⚠️ _No se encontraron áreas habilitadas._\n';
                }
                
                for (const area of activeAreas) {
                    const id = area.SubSys.id;
                    const name = area.SubSys.name || `Área ${id}`;
                    const armingStr = area.SubSys.arming; // puede ser "disarm", "away", "stay"
                    const isAlarm = area.SubSys.alarm; // true/false
                    
                    let armIcon = '🔓';
                    let armText = 'Desarmado';
                    if (armingStr === 'away') { armIcon = '🔐'; armText = 'Armado (Ausente)'; }
                    else if (armingStr === 'stay') { armIcon = '🏠'; armText = 'Armado (En Casa)'; }
                    
                    let alarmText = isAlarm ? ' 🚨 *¡EN ALARMA!*' : '';
                    
                    statusMsg += `${armIcon} *${name}*: ${armText}${alarmText}\n`;
                }
                
                return statusMsg;
            } else {
                return `📊 *Estado del Panel*\n\nRespuesta desconocida: \`${JSON.stringify(data).substring(0, 100)}\``;
            }
        } catch (error: any) {
            return `❌ No se pudo consultar el estado: ${error.message}`;
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Armar el sistema (partición 1, modo Away)
    // ─────────────────────────────────────────────────────────────
    public async arm(): Promise<string> {
        // En Hikvision DS-PHA, el comando de armado usa JSON a la ruta principal
        const body = JSON.stringify({
            "SubSysList": [{
                "SubSys": { "id": 1, "armType": "away" }
            }]
        });
        
        try {
            await this.put('/ISAPI/SecurityCP/control/arm', body, 'application/json');
            return '🔐 *Panel armado correctamente* ✅\n_Modo: Away (Ausente)_';
        } catch (error: any) {
            const code = error?.response?.status;
            const detail = error?.response?.data || '';
            console.error('\n[ISAPI DEBUG] Error al armar. Respuesta del panel:', detail || error.message);
            
            if (code === 401) return '❌ Error 401: Credenciales incorrectas al armar.';
            if (detail.includes('armedStatus')) return '⚠️ El panel ya se encuentra armado.';
            if (code === 400) return '❌ Error 400: El comando fue rechazado por el panel. Revisa la consola.';
            return `❌ Error al armar: ${error.message}`;
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Desarmar el sistema (partición 1, requiere PIN)
    // ─────────────────────────────────────────────────────────────
    public async disarm(pin: string, expectedPin: string): Promise<string> {
        if (pin !== expectedPin) {
            return '❌ *PIN incorrecto.* Intento registrado. 🚨';
        }
        
        const body = JSON.stringify({
            "SubSysList": [{
                "SubSys": { "id": 1 }
            }]
        });

        try {
            await this.put('/ISAPI/SecurityCP/control/disarm', body, 'application/json');
            return '🔓 *Panel desarmado correctamente* ✅';
        } catch (error: any) {
            const code = error?.response?.status;
            const detail = error?.response?.data || '';
            console.error('\n[ISAPI DEBUG] Error al desarmar. Respuesta del panel:', detail || error.message);
            
            if (code === 401) return '❌ Error 401: Credenciales incorrectas al desarmar.';
            if (detail.includes('disarmedStatus')) return '⚠️ El panel ya se encuentra desarmado.';
            if (code === 400) return '❌ Error 400: Comando rechazado por el panel. Revisa la consola.';
            return `❌ Error al desarmar: ${error.message}`;
        }
    }


    // ─────────────────────────────────────────────────────────────
    // Construcción del header Digest para autenticación
    // ─────────────────────────────────────────────────────────────
    private buildDigestHeader(authHeader: string, method: string, uri: string): string {
        const extract = (str: string, key: string) => {
            const regex = new RegExp(`${key}="(.*?)"`);
            const match = str.match(regex);
            return match ? match[1] : '';
        };

        const realm = extract(authHeader, 'realm');
        const nonce = extract(authHeader, 'nonce');
        const qop   = extract(authHeader, 'qop');

        this.ncount++;
        const nc     = ('00000000' + this.ncount).slice(-8);
        const cnonce = crypto.randomBytes(8).toString('hex');

        const ha1      = crypto.createHash('md5').update(`${this.user}:${realm}:${this.pass}`).digest('hex');
        const ha2      = crypto.createHash('md5').update(`${method}:${uri}`).digest('hex');
        const response = crypto.createHash('md5').update(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`).digest('hex');

        return `Digest username="${this.user}", realm="${realm}", nonce="${nonce}", uri="${uri}", qop=${qop}, nc=${nc}, cnonce="${cnonce}", response="${response}"`;
    }
}
