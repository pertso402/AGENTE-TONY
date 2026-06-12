# Deploy do Agente Tony Food

## ⚠️ Antes de tudo

Se você expôs sua chave OpenAI em algum lugar (chat, código, etc):
1. Acesse platform.openai.com/api-keys
2. Delete a chave antiga
3. Crie uma nova
4. Coloque no .env

---

## 1. Instalar dependências

```bash
cd agente
npm install
```

---

## 2. Testar localmente (sem WhatsApp)

```bash
# Teste básico
node test.js

# Teste com mensagem específica
node test.js "quero ver o cardapio"
node test.js "qual o horario de vocês?"
node test.js "quero 1 frango inteiro para retirar, pago no pix"
```

---

## 3. Deploy no Vercel

```bash
npx vercel --prod
```

Quando pedir variáveis de ambiente, adicione todas do arquivo `.env`.

A URL do webhook será:
```
https://[seu-projeto].vercel.app/api/webhook?secret=tonyfood2024
```

---

## 4. Configurar webhook na Evolution API

Após o deploy, configure o webhook na sua instância `7146`:

```bash
curl -X POST https://assistente-evolution-api.b1h6rm.easypanel.host/webhook/set/7146 \
  -H "apikey: 6AFED388BBA4-4A5F-B7FB-1300ABF0EF96" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://SEU-PROJETO.vercel.app/api/webhook?secret=tonyfood2024",
    "webhook_by_events": true,
    "webhook_base64": false,
    "events": ["MESSAGES_UPSERT"]
  }'
```

Ou faça pelo painel em:
https://assistente-evolution-api.b1h6rm.easypanel.host/manager
→ Instância 7146 → Webhook → cole a URL acima

---

## 5. Verificar se está funcionando

Após configurar o webhook, mande uma mensagem para o WhatsApp conectado
na instância `7146` e veja os logs em:
https://vercel.com/dashboard → seu projeto → Functions → Logs

---

## 6. Monitorar conversas

Todas as mensagens ficam salvas no Supabase:
- **conversas** → uma linha por cliente (telefone)
- **mensagens** → histórico completo com tokens gastos
- **pedidos** → origem: "agente" para pedidos feitos pelo bot

Acesse: https://supabase.com/dashboard/project/zkchsbcwlfcpcvqbbgss
