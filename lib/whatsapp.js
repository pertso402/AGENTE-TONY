// Enviar mensagem via Evolution API
async function enviarMensagem(telefone, texto) {
  const url = `${process.env.EVOLUTION_API_URL}/message/sendText/${process.env.EVOLUTION_INSTANCE}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': process.env.EVOLUTION_API_KEY,
    },
    body: JSON.stringify({
      number: telefone,
      text: texto,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Evolution API erro ${res.status}: ${err}`);
  }

  return res.json();
}

// Extrair telefone limpo do remoteJid da Evolution API
// Ex: "5588937277770@s.whatsapp.net" → "5588937277770"
function extrairTelefone(remoteJid) {
  return remoteJid.replace(/@.*$/, '');
}

// Extrair texto da mensagem (suporta vários tipos)
function extrairTexto(message) {
  return (
    message?.conversation ||
    message?.extendedTextMessage?.text ||
    message?.imageMessage?.caption ||
    null
  );
}

module.exports = { enviarMensagem, extrairTelefone, extrairTexto };
