const sb = require('./supabase');

// ── Definições das tools (formato OpenAI) ────────────────────────────────────

const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'buscar_cardapio',
      description: 'Retorna os produtos disponíveis agrupados por categoria e o status da loja. Use sempre que o cliente pedir o cardápio ou precisar saber os produtos.',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'registrar_pedido',
      description: 'Registra o pedido no sistema após confirmar TODOS os dados com o cliente (itens, entrega e pagamento).',
      parameters: {
        type: 'object',
        properties: {
          cliente_nome:         { type: 'string', description: 'Nome completo do cliente' },
          cliente_telefone:     { type: 'string', description: 'Telefone com DDI (ex: 5588999999999)' },
          itens: {
            type: 'array',
            description: 'Lista de itens do pedido',
            items: {
              type: 'object',
              properties: {
                produto_id:     { type: 'string', description: 'UUID do produto (se disponível)' },
                produto_nome:   { type: 'string', description: 'Nome do produto' },
                quantidade:     { type: 'number' },
                preco_unitario: { type: 'number', description: 'Preço em reais' },
                observacao:     { type: 'string' },
              },
              required: ['produto_nome', 'quantidade', 'preco_unitario'],
            },
          },
          tipo_entrega:          { type: 'string', enum: ['retirada', 'delivery'] },
          endereco_rua:          { type: 'string' },
          endereco_numero:       { type: 'string' },
          endereco_bairro:       { type: 'string' },
          endereco_complemento:  { type: 'string' },
          forma_pagamento:       { type: 'string', enum: ['pix', 'dinheiro', 'cartao'] },
          troco_para:            { type: 'number', description: 'Valor para troco (só dinheiro)' },
          observacoes:           { type: 'string', description: 'Obs gerais do pedido' },
        },
        required: ['cliente_nome', 'cliente_telefone', 'itens', 'tipo_entrega', 'forma_pagamento'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'buscar_pedido',
      description: 'Retorna o status de um pedido pelo número. Use quando o cliente perguntar sobre um pedido já feito.',
      parameters: {
        type: 'object',
        properties: {
          numero_pedido: { type: 'number', description: 'Número do pedido (ex: 1, 42)' },
        },
        required: ['numero_pedido'],
      },
    },
  },
];

// ── Implementações ────────────────────────────────────────────────────────────

async function buscarCardapio() {
  const { data: cfgs } = await sb
    .from('configuracoes')
    .select('chave,valor')
    .in('chave', ['loja_aberta', 'taxa_entrega', 'chave_pix', 'whatsapp', 'horario_abertura', 'horario_fechamento']);

  const cfg = {};
  (cfgs || []).forEach(r => (cfg[r.chave] = r.valor));

  const { data: cats }  = await sb.from('categorias').select('*').eq('ativa', true).order('ordem');
  const { data: prods } = await sb.from('produtos').select('*').eq('disponivel', true).order('ordem');

  const cardapio = (cats || []).map(cat => ({
    nome: cat.nome,
    icone: cat.icone,
    produtos: (prods || [])
      .filter(p => p.categoria_id === cat.id && p.preco > 0)
      .map(p => ({ id: p.id, nome: p.nome, descricao: p.descricao, preco: p.preco })),
  })).filter(c => c.produtos.length > 0);

  return {
    loja_aberta: cfg.loja_aberta === 'true',
    horario: `${cfg.horario_abertura || '11:00'} às ${cfg.horario_fechamento || '18:00'}`,
    taxa_entrega: Number(cfg.taxa_entrega || 7),
    chave_pix: cfg.chave_pix || cfg.whatsapp || process.env.WHATSAPP_TONY,
    cardapio,
  };
}

async function registrarPedido(args, conversaId) {
  let {
    cliente_nome, cliente_telefone, itens,
    tipo_entrega, forma_pagamento,
    endereco_rua, endereco_numero, endereco_bairro, endereco_complemento,
    troco_para, observacoes,
  } = args;

  // Fallback: buscar telefone da conversa se o agente não passou
  if (!cliente_telefone && conversaId) {
    const { data: conv } = await sb.from('conversas').select('cliente_telefone,cliente_nome').eq('id', conversaId).single();
    if (conv) {
      cliente_telefone = cliente_telefone || conv.cliente_telefone;
      cliente_nome     = cliente_nome || conv.cliente_nome || 'Cliente';
    }
  }

  const taxa     = tipo_entrega === 'delivery' ? Number(process.env.TAXA_ENTREGA || 7) : 0;
  const subtotal = itens.reduce((s, i) => s + i.preco_unitario * i.quantidade, 0);
  const total    = subtotal + taxa;

  // Upsert cliente
  let clienteId = null;
  const { data: cli } = await sb
    .from('clientes')
    .upsert({
      telefone: cliente_telefone, nome: cliente_nome,
      ...(tipo_entrega === 'delivery' ? { endereco_rua, endereco_numero, endereco_bairro, endereco_complemento } : {}),
    }, { onConflict: 'telefone' })
    .select('id').single();
  if (cli) clienteId = cli.id;

  // Insert pedido
  const { data: ped, error } = await sb
    .from('pedidos')
    .insert({
      cliente_id: clienteId, cliente_nome, cliente_telefone,
      tipo_entrega, forma_pagamento,
      subtotal, taxa_entrega: taxa, total,
      status: forma_pagamento === 'pix' ? 'aguardando_comprovante' : 'novo',
      origem: 'agente', via_agente: true,
      conversa_id: conversaId || null,
      observacoes: observacoes || null,
      ...(troco_para ? { troco_para: Number(troco_para) } : {}),
      ...(tipo_entrega === 'delivery' ? { endereco_rua, endereco_numero, endereco_bairro, endereco_complemento } : {}),
    })
    .select('id,numero').single();

  if (error) throw new Error(`Erro ao registrar: ${error.message}`);

  await sb.from('itens_pedido').insert(
    itens.map(i => ({
      pedido_id: ped.id, produto_id: i.produto_id || null,
      produto_nome: i.produto_nome,
      preco_unitario: i.preco_unitario, quantidade: i.quantidade,
      subtotal: i.preco_unitario * i.quantidade,
      observacao: i.observacao || null,
    }))
  );

  if (conversaId) {
    await sb.from('conversas')
      .update({ pedido_em_andamento_id: ped.id, updated_at: new Date().toISOString() })
      .eq('id', conversaId);
  }

  return { sucesso: true, numero: ped.numero, id: ped.id, subtotal, taxa_entrega: taxa, total };
}

async function buscarPedido(args) {
  const { data: ped } = await sb
    .from('pedidos')
    .select('id,numero,status,total,tipo_entrega,created_at')
    .eq('numero', args.numero_pedido)
    .single();

  if (!ped) return { encontrado: false };

  const statusLabels = {
    aguardando_comprovante: 'Aguardando comprovante do PIX',
    novo: 'Recebido, aguardando preparo',
    em_preparo: 'Em preparo 👨‍🍳',
    pronto: 'Pronto! Pode buscar 🎉',
    saiu_entrega: 'Saiu para entrega 🛵',
    finalizado: 'Finalizado ✅',
    cancelado: 'Cancelado',
  };

  const { data: itens } = await sb
    .from('itens_pedido').select('produto_nome,quantidade,subtotal').eq('pedido_id', ped.id);

  return {
    encontrado: true,
    numero: ped.numero,
    status_label: statusLabels[ped.status] || ped.status,
    total: ped.total,
    tipo_entrega: ped.tipo_entrega,
    itens: (itens || []).map(i => `${i.quantidade}x ${i.produto_nome}`),
    horario: new Date(ped.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  };
}

// ── Executor ─────────────────────────────────────────────────────────────────

async function executarTool(nome, input, conversaId) {
  console.log(`[tool] ${nome}`, JSON.stringify(input));
  try {
    if (nome === 'buscar_cardapio')  return await buscarCardapio();
    if (nome === 'registrar_pedido') return await registrarPedido(input, conversaId);
    if (nome === 'buscar_pedido')    return await buscarPedido(input);
    return { erro: `Tool desconhecida: ${nome}` };
  } catch (e) {
    console.error(`[tool error] ${nome}:`, e.message);
    return { erro: e.message };
  }
}

module.exports = { TOOL_DEFINITIONS, executarTool };
