import axios from 'axios';
import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config();

class SimpleISAPI {
    private baseUrl = `http://${process.env.PANEL_IP}:${process.env.PANEL_PORT}`;
    private user = process.env.PANEL_USER || '';
    private pass = process.env.PANEL_PASSWORD || '';
    private ncount = 0;

    private buildDigestHeader(authHeader: string, method: string, uri: string): string {
        const extract = (str: string, key: string) => {
            const match = str.match(new RegExp(`${key}="(.*?)"`));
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

    public async putJson(uri: string, body: string) {
        try {
            return await axios.put(`${this.baseUrl}${uri}`, body, { 
                timeout: 3000,
                headers: { 'Content-Type': 'application/json' }
            });
        } catch (error: any) {
            if (error.response && error.response.status === 401) {
                const authHeader = error.response.headers['www-authenticate'];
                const digest = this.buildDigestHeader(authHeader, 'PUT', uri);
                return await axios.put(`${this.baseUrl}${uri}`, body, {
                    headers: { 'Authorization': digest, 'Content-Type': 'application/json' },
                    timeout: 3000
                });
            }
            throw error;
        }
    }
}

async function testArming() {
    const isapi = new SimpleISAPI();

    const putTests = [
        { ep: '/ISAPI/SecurityCP/control/arm', body: '{"SubSysList": [{"SubSys": {"id": 1}}], "armType": "away"}' },
        { ep: '/ISAPI/SecurityCP/control/arm', body: '{"SubSysList": [{"SubSys": {"id": 1, "arming": "away"}}]}' },
        { ep: '/ISAPI/SecurityCP/control/arm', body: '{"SubSysList": [{"SubSys": {"id": 1, "armType": "away"}}]}' },
        { ep: '/ISAPI/SecurityCP/control/disarm', body: '{"SubSysList": [{"SubSys": {"id": 1}}]}' },
        { ep: '/ISAPI/SecurityCP/control/disarm', body: '{"SubSysList": [{"SubSys": {"id": 1, "armType": "disarm"}}]}' }
    ];

    console.log(`\n🔍 Probando métodos de Desarmado (JSON)...`);
    
    for (const test of putTests) {
        try {
            const res = await isapi.putJson(test.ep, test.body);
            console.log(`✅ [200 OK] -> ${test.ep} (Body: ${test.body})`);
            console.log(res.data);
            return;
        } catch (error: any) {
            const status = error?.response?.status;
            const data = error?.response?.data ? JSON.stringify(error.response.data) : '';
            console.log(`❌ [${status || 'ERR'}] -> ${test.ep} (Body: ${test.body})`);
            console.log(`   Detalle: ${data}`);
        }
    }
}

testArming();
