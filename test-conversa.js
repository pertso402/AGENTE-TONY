// Simula uma conversa completa: cardápio → pedido → confirmação → salva no Supabase
require('dotenv').config();

const { processarMensagem } = require('./lib/agent');

const TELEFONE = '5588900000002'; // número diferente = conversa nova

const CONVERSA = [
  'Oi! Vi o QR code de vocês. Como funciona?',
  'Me manda o cardápio',
  'Quero 1 frango inteiro e 1 coca-cola lata',
  'Vou retirar no local',
  'Pago no pix',
  'Sim, pode confirmar!',
];

async function main() {
  console.log('\n🔥 TESTE DE CONVERSA — TONY FOOD AGENTE\n');
  console.log('='.repeat(55));

  for (const msg of CONVERSA) {
    console.log(`\n👤 Cliente: ${msg}`);
    console.log('─'.repeat(55));

    try {
      const resposta = await processarMensagem({
        telefone: TELEFONE,
        texto: msg,
        nomeCliente: 'Cliente Teste',
      });
      console.log(`🤖 Tony Bot:\n${resposta}`);
    } catch (err) {
      console.error('❌ ERRO:', err.message);
      break;
    }

    console.log('─'.repeat(55));
    // Pequena pausa entre mensagens
    await new Promise(r => setTimeout(r, 1000));
  }

  console.log('\n✅ Teste concluído! Verifique o painel de pedidos.\n');
}

main();
