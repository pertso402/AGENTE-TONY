require('dotenv').config();
const express = require('express');
const webhookHandler = require('./api/webhook');

const app = express();
app.use(express.json({ limit: '10mb' }));

app.post('/api/webhook', webhookHandler);

app.get('/', (req, res) => res.json({ ok: true, service: 'Tony Food Agente' }));
app.get('/health', (req, res) => res.json({ ok: true, ts: new Date().toISOString() }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`[server] Tony Food Agente rodando na porta ${PORT}`));
