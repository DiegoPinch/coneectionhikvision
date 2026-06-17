import { Router } from 'express';
import { ISAPIClient } from '../services/isapiClient';

export const createApiRouter = (isapiClient: ISAPIClient) => {
    const router = Router();

    router.get('/status', async (req, res) => {
        try {
            // Ejemplo básico: pedimos el System/status al panel
            // En paneles AX Pro suele estar bajo /ISAPI/System/status
            const response = await isapiClient.get('/ISAPI/System/status');
            // Como ISAPI devuelve XML, simplemente lo mandamos o lo parseamos.
            res.set('Content-Type', 'application/xml');
            res.status(200).send(response.data);
        } catch (error: any) {
            console.error('[API] Error fetching ISAPI status:', error.message);
            res.status(500).json({ error: 'Failed to communicate with panel via ISAPI' });
        }
    });

    router.post('/arm', async (req, res) => {
        try {
            // Para armar se necesita hacer un PUT al endpoint de control de área
            // Ej: /ISAPI/SecurityCP/control/arm/1
            // De momento dejamos este endpoint de "paso 1" sin implementar
            res.status(200).json({ message: 'Arm command received (Logica ISAPI PUT no implementada aun)' });
        } catch (error) {
            res.status(500).json({ error: 'Failed to send arm command' });
        }
    });

    return router;
};
