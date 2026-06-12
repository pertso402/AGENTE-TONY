// Script para testar o agente sem precisar do WhatsApp
// Uso: node test.js
// Ou: node test.js "quero ver o cardapio"

require('dotenv').config();
const { processarMensagem } = require('./lib/agent');

const mensagem = process.argv[2] || 'Oi! Quero fazer um pedido';
const telefone = '5500000000001'; // número fictício para teste

async function main() {
  console.log('─'.repeat(50));
  console.log(`Enviando: "${mensagem}"`);
  console.log('─'.repeat(50));

  try {
    const resposta = await processarMensagem({
      telefone,
      texto: mensagem,
      nomeCliente: 'Teste',
    });
    console.log('\nResposta do agente:\n');
    console.log(resposta);
    console.log('\n' + '─'.repeat(50));
  } catch (err) {
    console.error('ERRO:', err.message);
    if (err.message.includes('OPENAI_API_KEY')) {
      console.error('\n⚠️  Configure sua OPENAI_API_KEY no arquivo .env');
    }
    if (err.message.includes('SUPABASE')) {
      console.error('\n⚠️  Verifique SUPABASE_URL e SUPABASE_SERVICE_KEY no .env');
    }
  }
}

main();
