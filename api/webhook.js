const { processarMensagem } = require('../lib/agent');
const { enviarMensagem, extrairTelefone, extrairTexto } = require('../lib/whatsapp');

// Mensagens para tipos não-texto (áudio, imagem, sticker, etc.)
const MSG_NAOSUPORTA = 'Oi! Por enquanto só consigo ler mensagens de texto 😊 Me diga o que você quer pedir!';

// Fila simples em memória para evitar processar duas msgs do mesmo número ao mesmo tempo
const emProcessamento = new Set();

module.exports = async function handler(req, res) {
  // Só aceita POST
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Verificação de segurança via query param (opcional)
  const secret = req.query.secret || req.headers['x-webhook-secret'];
  if (process.env.WEBHOOK_SECRET && secret !== process.env.WEBHOOK_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  // Responde 200 imediatamente para a Evolution API não reenviar
  res.status(200).json({ ok: true });

  try {
    const body = req.body;

    // Debug: log completo do payload recebido
    console.log('[webhook] payload:', JSON.stringify(body)?.slice(0, 500));

    // Evolution API: evento de nova mensagem
    if (body?.event !== 'messages.upsert') {
      console.log('[webhook] evento ignorado:', body?.event);
      return;
    }

    const data = body?.data;
    if (!data) return;

    const key     = data.key;
    const message = data.message;

    // Ignorar mensagens enviadas por mim mesmo
    if (key?.fromMe) return;

    // Ignorar grupos (@g.us)
    const remoteJid = key?.remoteJid || '';
    if (remoteJid.includes('@g.us')) return;

    // Extrair telefone e texto
    const telefone  = extrairTelefone(remoteJid);
    const texto     = extrairTexto(message);
    const nomePush  = data.pushName || null;

    if (!telefone) return;

    // Se não tem texto (áudio, imagem, sticker), avisa o cliente
    if (!texto || texto.trim() === '') {
      await enviarMensagem(telefone, MSG_NAOSUPORTA);
      return;
    }

    // Evitar processamento duplicado para o mesmo número
    if (emProcessamento.has(telefone)) {
      console.log(`[webhook] ${telefone} já em processamento, ignorando`);
      return;
    }

    emProcessamento.add(telefone);

    try {
      const resposta = await processarMensagem({
        telefone,
        texto: texto.trim(),
        nomeCliente: nomePush,
      });

      await enviarMensagem(telefone, resposta);
    } finally {
      emProcessamento.delete(telefone);
    }

  } catch (err) {
    console.error('[webhook] erro:', err);
    // Não relança — já respondemos 200 para a Evolution API
  }
};
