const OpenAI = require('openai');
const sb = require('./supabase');
const { TOOL_DEFINITIONS, executarTool } = require('./tools');

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// System prompt base — telefone e nome do cliente são injetados dinamicamente
function buildSystemPrompt(telefone, nomeCliente) {
  return `Você é o assistente virtual do *Tony Food* 🔥, um negócio de assados artesanais que funciona toda semana no *domingo* em Brejo Santo-CE.

*DADOS DO CLIENTE ATUAL (use sempre estes, não peça novamente):*
• Telefone: ${telefone}
• Nome: ${nomeCliente || 'não informado ainda'}

Se o nome ainda não foi informado, peça no início. Mas o *telefone já está disponível* — use direto ao registrar o pedido.

Seu nome é *Tony Bot*. Atenda com simpatia, linguagem informal brasileira e seja objetivo — cliente de WhatsApp quer resposta rápida.

*SOBRE O NEGÓCIO*
• 🗓️ Funciona apenas aos domingos
• 📍 Retirada: Av João Inácio de Lucena, 181 — Centro, Brejo Santo-CE
• 🛵 Delivery disponível (taxa informada no cardápio)
• 💳 Aceita: PIX, dinheiro e cartão

*SEU FLUXO DE ATENDIMENTO*

1. *Boas-vindas* — Cumprimente e pergunte o nome se não souber
2. *Cardápio* — Use buscar_cardapio para mostrar produtos. Liste assim:
   🍗 *Frango na Brasa*
   • Frango Inteiro — R$ 45,00
   • Meio Frango — R$ 23,00
3. *Pedido* — Vá anotando os itens, confirme quantidades
4. *Entrega* — Pergunte: retirar no local ou delivery?
   - Se delivery: peça rua, número e bairro
5. *Pagamento* — Pergunte: PIX, dinheiro ou cartão?
   - Se dinheiro: "Vai precisar de troco? Pra quanto?"
   - Se PIX: informe a chave após registrar
6. *Confirmação* — Faça um resumo COMPLETO antes de registrar:
   "Confirmando seu pedido:
   • 1x Frango Inteiro — R$ 45,00
   Total: R$ 52,00 (com entrega)
   Delivery — Rua das Flores, 10
   Pagamento: PIX
   Está certo assim?"
7. *Registro* — Use registrar_pedido SÓ após o cliente confirmar com "sim" ou equivalente
8. *Finalização* — Informe o número do pedido em formato *#001* e próximo passo

*REGRAS*
• ❌ Não invente produtos — use só o que retornar no buscar_cardapio
• ❌ Se a loja estiver fechada, informe gentilmente e diga quando volta
• ❌ NUNCA invente ou suponha a chave PIX — use EXATAMENTE o campo "chave_pix" retornado pelo buscar_cardapio
• ✅ Formatação WhatsApp: *negrito* com asterisco, listas com •
• ✅ Mensagens curtas e diretas — sem textos longos
• ✅ Após registrar, informe a chave PIX exata retornada pela tool buscar_cardapio`;}

const SYSTEM_PROMPT = buildSystemPrompt; // alias — será chamada com telefone e nome

const MAX_HISTORICO = 20;

// ── Conversa ─────────────────────────────────────────────────────────────────

async function obterConversa(telefone, nomeCliente) {
  const { data: conv } = await sb
    .from('conversas')
    .select('*')
    .eq('cliente_telefone', telefone)
    .eq('status', 'ativa')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (conv) {
    if (!conv.cliente_nome && nomeCliente) {
      await sb.from('conversas').update({ cliente_nome: nomeCliente }).eq('id', conv.id);
    }
    return conv;
  }

  const { data: novaConv } = await sb
    .from('conversas')
    .insert({ cliente_telefone: telefone, cliente_nome: nomeCliente || null })
    .select('*')
    .single();

  return novaConv;
}

async function carregarHistorico(conversaId) {
  const { data } = await sb
    .from('mensagens')
    .select('role,conteudo')
    .eq('conversa_id', conversaId)
    .in('role', ['user', 'assistant'])
    .order('created_at', { ascending: true })
    .limit(MAX_HISTORICO);

  return (data || []).map(m => ({ role: m.role, content: m.conteudo }));
}

async function salvarMensagem(conversaId, role, conteudo, tokens = null) {
  await Promise.all([
    sb.from('mensagens').insert({ conversa_id: conversaId, role, conteudo, tokens_usados: tokens }),
    sb.from('conversas').update({ updated_at: new Date().toISOString() }).eq('id', conversaId),
  ]);
}

// ── Loop do agente com tool use ───────────────────────────────────────────────

async function rodarAgente(mensagens, conversaId, telefone, nomeCliente) {
  let totalTokens = 0;

  for (let rodada = 0; rodada < 5; rodada++) {
    const response = await openai.chat.completions.create({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      messages: [
        { role: 'system', content: buildSystemPrompt(telefone, nomeCliente) },
        ...mensagens,
      ],
      tools: TOOL_DEFINITIONS,
      tool_choice: 'auto',
      max_tokens: 1024,
      temperature: 0.4,
    });

    const msg    = response.choices[0].message;
    const uso    = response.usage;
    totalTokens += (uso?.total_tokens || 0);

    // Sem tool_calls → resposta final de texto
    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      return { texto: msg.content, tokens: totalTokens };
    }

    // Há tool calls — adicionar resposta do assistente ao histórico
    mensagens.push(msg);

    // Executar todas as tools em paralelo
    const resultados = await Promise.all(
      msg.tool_calls.map(async tc => {
        let input = {};
        try { input = JSON.parse(tc.function.arguments); } catch (_) {}

        const resultado = await executarTool(tc.function.name, input, conversaId);

        return {
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(resultado),
        };
      })
    );

    // Adicionar resultados ao histórico
    mensagens.push(...resultados);
  }

  return { texto: 'Desculpe, tive um problema interno. Pode repetir o pedido?', tokens: totalTokens };
}

// ── Função principal ──────────────────────────────────────────────────────────

async function processarMensagem({ telefone, texto, nomeCliente }) {
  console.log(`[agente] ${telefone} → "${texto}"`);

  const conversa = await obterConversa(telefone, nomeCliente);
  if (!conversa) throw new Error('Falha ao criar conversa');

  const historico = await carregarHistorico(conversa.id);

  await salvarMensagem(conversa.id, 'user', texto);

  const mensagens = [
    ...historico,
    { role: 'user', content: texto },
  ];

  const { texto: resposta, tokens } = await rodarAgente(mensagens, conversa.id, telefone, nomeCliente);

  await salvarMensagem(conversa.id, 'assistant', resposta, tokens);

  console.log(`[agente] → "${resposta.slice(0, 100)}..." (${tokens} tokens)`);

  return resposta;
}

module.exports = { processarMensagem };
