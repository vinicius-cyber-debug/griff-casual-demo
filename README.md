# Griff Casual — loja e painel administrativo

Vitrine streetwear em React, com painel administrativo, Supabase Auth, PostgreSQL e Supabase Storage.

- Vitrine: https://vinicius-cyber-debug.github.io/griff-casual-demo/
- Administração com login: https://vinicius-cyber-debug.github.io/griff-casual-demo/#/admin
- Painel de demonstração: https://vinicius-cyber-debug.github.io/griff-casual-demo/?demo=1#/admin

## Recursos

- Cadastro, edição, duplicação e arquivamento de roupas.
- Até cinco fotos por roupa; otimização de imagens e biblioteca reutilizável.
- Categorias e variações de tamanho/cor com SKU, estoque, custo, preço e preço anterior.
- Entradas e saídas de estoque, alertas e histórico de movimentações.
- Pedidos manuais com reserva de estoque, pagamento, preparação, envio, entrega, cancelamento e devolução.
- Clientes e histórico de pedidos; cupons percentuais ou fixos com validade e limites.
- Despesas, receita recebida, ticket médio, resultado estimado e ranking de produtos.
- Exportação CSV e JSON, configurações da loja e registro das últimas alterações.
- Busca, favoritos e sacola na vitrine; produtos ativos são lidos do catálogo público do Supabase.

## Acesso real e demonstração

O usuário do painel é o e-mail individual cadastrado para a pessoa da equipe. Para entrar, informe esse e-mail e a senha. No primeiro acesso ou se esquecer a senha, use a opção de definição ou recuperação na tela de entrada. Abra o link enviado à sua caixa de e-mail e escolha a nova senha no painel. Quem já tinha conta e entrava por link pode usar esse mesmo fluxo.

A autenticação de senha é feita pelo Supabase Auth. A Edge Function verifica a sessão e consulta o perfil desse e-mail na tabela privada `griff_staff_access` a cada requisição.

| Perfil | Operação permitida |
| --- | --- |
| `caixa` | Abertura, movimentação e fechamento do próprio turno, vendas pelo PDV e comprovante próprio. A seleção do cliente mostra apenas nome e identificador. |
| `estoque` | Consulta de saldos e movimentações, com ajustes por variante. |
| `gerencia` | Gestão completa, incluindo pedidos manuais, custos, financeiro, estornos, mídia e exportações. |

Na vitrine, todos os perfis recebem o catálogo público. No painel, leitura e gravação devolvem dados específicos do perfil.

Em **Configurações → Equipe**, entre como gerência, informe o e-mail individual da pessoa, escolha **Caixa**, **Estoque** ou **Gerência** e clique em **Cadastrar na equipe**. Quem já tem uma conta confirmada usa o mesmo login e senha. Para uma conta nova ou pendente, a Griff solicita um convite por e-mail para a pessoa definir a própria senha. Se o provedor de e-mail falhar, o painel informa que o acesso foi cadastrado e permite tentar o envio novamente.

A lista mostra o perfil e a situação de cada conta. Use **Alterar perfil** ou **Revogar acesso** na linha da pessoa e confirme. A API confere o perfil em cada requisição. A revogação preserva o histórico de vendas e a identidade de login. Para alterar o acesso da própria conta, outra pessoa com gerência precisa fazer a alteração. Na demonstração, os cadastros ficam no navegador e o envio de convite é simulado.

O parâmetro `?demo=1` abre uma demonstração isolada, com dados fictícios no IndexedDB do navegador. Ela não modifica o banco real. Não cadastre dados pessoais reais na demonstração.

O catálogo inicial tem oito produtos ilustrativos, preservando a vitrine original. No ambiente real, pedidos, clientes, cupons e despesas começam vazios. Substitua fotos, descrições, tamanhos, custos e preços antes de operar uma loja real.

## Rodar localmente

Requer Node.js 22.12 ou superior e npm:

```sh
npm install
npm run dev
```

Abra a URL exibida no terminal. Para testar o painel sem uma conta administrativa, acrescente `?demo=1#/admin`. Para verificar as regras de negócio, execute `npm test`.

```sh
npm run build:pages
npm run build:function
```

A primeira tarefa gera `docs/`, publicada pelo GitHub Pages a partir de `main` e `/docs`. A segunda gera `work/griff-admin-edge.js`, a função única para publicar no editor do Supabase. `npm run build` gera `dist/` para outra hospedagem estática.

## Configuração do Supabase

O projeto em uso está identificado em `public/runtime.js`. A chave `sb_publishable_…` é uma chave pública de conexão; ela não dá acesso aos registros administrativos. Nunca coloque senha do banco, chave secreta, token de usuário ou chave de serviço no frontend ou no GitHub.

Em uma instalação existente, aplique as migrações pendentes de `supabase/migrations/`, publique a função `griff-admin` e depois o frontend de `docs/`. A migração de gestão da equipe mantém as autorizações existentes. A função SQL de gestão só pode ser chamada pelo serviço e confere a identidade e o acesso de gerência antes de administrar a lista.

Para uma nova instalação, siga a sequência abaixo.

1. Aplique os arquivos de `supabase/migrations/` na ordem indicada pelos nomes.
2. Aplique `supabase/seed.sql` somente para iniciar o catálogo ilustrativo. O comando não sobrescreve uma loja já existente.
3. Para uma loja nova, crie a primeira conta em **Authentication → Users**, confirme o e-mail e vincule esse mesmo e-mail à gerência no SQL Editor. Os demais acessos são cadastrados em **Configurações → Equipe**.

```sql
insert into public.griff_staff_access(email, role)
values ('gerencia@exemplo.com', 'gerencia')
on conflict (email) do nothing;
```

4. Publique a função `griff-admin` com o arquivo gerado por `npm run build:function`. Ela usa as variáveis de servidor `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`, fornecidas pelo ambiente do Supabase. O handler valida cada sessão com `auth.getUser()` e consulta a tabela privada de perfis.
5. A configuração `verify_jwt = false` evita a validação antiga limitada ao segredo legado do gateway; a validação dos JWTs atuais permanece obrigatória dentro da função. A vitrine usa a rota pública de catálogo da Edge Function. A RPC SQL permanece disponível para leitores legados.
6. Configure a Site URL para o endereço final da vitrine e permita o retorno `https://SEU-ENDERECO/?admin=1` em Authentication > URL Configuration.
7. Atualize `public/runtime.js` e a lista de origens permitidas da Edge Function para a nova hospedagem; gere e publique novamente o frontend.

As tabelas administrativas têm RLS e nenhum acesso direto de `anon` ou `authenticated`. A função SQL pública não retorna clientes, pedidos, custos, despesas ou atividade. Somente fotos de produtos ficam públicas no bucket `griff-products`; o envio é autorizado no backend. Os arquivos aceitos são JPG, PNG e WebP, limitados a 1,5 MB após otimização.

## Como o estoque e as vendas funcionam

### Promoções, compras, clientes e marketing

- **Promoções:** seleção de roupas, desconto percentual ou em reais por peça e vigência pelo calendário de Manaus. Entre ofertas simultâneas, aplica-se o menor preço; o preço mínimo é R$ 0,01. Cupons podem ser aplicados sobre o preço promocional. Vitrine, sacola, WhatsApp e PDV usam o preço efetivo, e o servidor refaz a conta antes de registrar a venda. O preço base e os custos de vendas antigas são preservados.
- **Peças paradas:** estoque disponível sem venda paga válida há 30/60/90/180 dias. Sem venda anterior, usa a data do cadastro ou da última entrada. Exclui estoque zero e arquivados; não representa idade individual de lotes.
- **Compras e fornecedores:** cadastro de fornecedor, compra por variação, recebimento e pagamento manual separados. Receber soma estoque e recalcula custo médio ponderado; repetir a confirmação não duplica entrada. Compras recebidas não são editadas/canceladas, e uma compra paga não pode ser cancelada. Não há recebimento parcial ou estorno de compra nesta versão. Valores a pagar são separados de despesas operacionais, pois o custo das peças já entra no resultado quando vendidas.
- **Histórico do cliente:** pedidos vinculados pelo ID do cadastro, valores recebidos, ticket, última compra e tamanhos. Nome ou e-mail iguais não associam compras automaticamente. Selecione o cliente no PDV para vincular a venda.
- **Marketing:** calendário de campanhas, canal, peças, mensagem e anotações internas. O texto pode ser gerado a partir dos preços atuais, copiado ou exportado. Publicação e envio são manuais; não há anúncios pagos ou disparos automáticos.
- **Banners:** até cinco ativos, com imagem enviada para o Storage ou escolhida da biblioteca, textos, botão, destino e ordem. O carrossel é controlado por setas; sem banners ativos, permanece a apresentação original.

Dados legados recebem as novas coleções na próxima alteração, sem apagar o catálogo ou os pedidos. O endpoint público `GET /functions/v1/griff-admin/catalog` expõe produtos ativos, suas categorias na ordem cadastrada, promoções, banners e nome/Instagram da loja; o frontend atual usa esse endpoint. A RPC SQL anterior continua disponível para compatibilidade. Compras, fornecedores, campanhas internas e clientes permanecem privados.

### PDV e uso pelo celular

Abra `#/admin/pdv` ou toque em **PDV** na navegação inferior. Informe o saldo inicial em dinheiro e toque em **Abrir caixa**. Busque pelo nome, SKU do produto ou SKU da variação; escolha tamanho e cor; confira a sacola. O cliente é opcional: sem identificação, a venda usa “Cliente balcão” e não cria um contato na agenda. Cupons usam as mesmas regras do painel. Escolha Pix, cartão ou dinheiro; para dinheiro, informe o valor recebido e confira o troco.

O operador deve confirmar que recebeu o pagamento fora do sistema e entregou as peças. A operação `pos.checkout` registra pagamento, entrega, baixa de estoque, recebimento do turno e histórico na mesma transação. O servidor confere preços, estoque, cupom, total e recebimento em dinheiro. Uma referência única impede repetir a mesma venda, mesmo depois de reconectar com outro identificador de comando. Uma resposta incerta bloqueia mudanças na venda até verificar o registro. A sacola e uma eventual tentativa pendente ficam no `sessionStorage` daquela aba; mantenha-a aberta até confirmar o resultado. O PDV real exige conexão com a internet.

O resumo pode ser impresso ou salvo como PDF pelo navegador e reimpresso nos detalhes do pedido. Ele não é nota fiscal. Não há cobrança de Pix/cartão, integração com maquininha ou emissão fiscal. Registre taxas e despesas no financeiro.

#### Conferência do turno

Cada operador mantém um turno aberto por vez. Em **Saldo e recebimentos do turno**, confira os totais brutos das vendas presenciais em dinheiro, Pix e cartão. O saldo esperado em dinheiro soma o fundo inicial, as vendas já descontado o troco e os suprimentos, e subtrai as retiradas. Use **Movimentar dinheiro** para registrar a entrada ou saída de numerário e seu motivo.

Em **Fechar caixa**, conte o dinheiro físico e confira as vendas de Pix e cartão pelos comprovantes do turno. Informe os três valores, inclusive zero quando aplicável. Depois de **Confirmar fechamento**, o PDV mostra o esperado, o contado e a diferença por meio. Valor negativo indica falta. Cada fechamento guarda a conferência daquela data. O operador consulta seus próprios turnos no PDV em **Consultar turnos**. A gerência consulta também os turnos dos demais operadores.

Vendas anteriores à implantação continuam nos pedidos e no financeiro. Cada novo turno começa com o fundo informado. O financeiro registra estornos na data da devolução. Se o reembolso sair fisicamente da gaveta, lance também a retirada no turno em que o dinheiro saiu, identificando o pedido no motivo. A retirada serve à conferência física e não gera outra despesa financeira.

No celular, Início, PDV, Produtos e Pedidos ficam na barra inferior; **Mais** abre todas as opções. Tabelas viram cartões com rótulos, formulários têm campos maiores e o PDV separa escolha de peças e conferência da sacola. A vitrine também tem alvos de toque maiores. A demonstração `?demo=1#/admin/pdv` usa dados locais; o modo **CONEXÃO SEGURA** usa a conta administradora e o banco da loja.

Criar um pedido reserva o estoque imediatamente. O cancelamento de um pedido pendente devolve as peças uma única vez. Pedidos pagos precisam de registro de estorno/devolução. O operador escolhe se as peças voltam ao estoque. Tamanhos e cores de uma variação com histórico não podem ser reaproveitados; crie uma variação nova.

Antes de salvar um pedido manual pago, o operador confere itens, subtotal, cupom, desconto, frete, total e meio de pagamento. Se a cotação mudar, a confirmação deve ser refeita. Os cupons continuam válidos até o fim da data indicada em Manaus.

Os preços do pedido são definidos pelo servidor a partir do catálogo e ficam registrados no histórico, mesmo depois de editar o produto. As atualizações usam uma versão do banco e uma transação para impedir perda de alterações simultâneas e venda com estoque negativo. Após conflito, atualize os dados e revise a operação.

O envio de foto é independente do cadastro: uma foto enviada pode continuar na biblioteca mesmo se o formulário da roupa for cancelado.

## Limites operacionais

- Pagamentos e estornos são registros manuais de operações realizadas fora do sistema. O painel não cobra cartões nem movimenta dinheiro.
- O checkout público registra uma solicitação e abre o WhatsApp com a referência, peças, tamanhos, cores, quantidades, subtotal, nome opcional e preferência de recebimento. O cliente envia a mensagem e combina o frete com a loja. Em **Pedidos → Solicitações do WhatsApp**, a gerência busca a referência, revisa os dados já preenchidos e cria o pedido. A reserva de estoque acontece nessa conversão. O catálogo inicial continua ilustrativo; substitua os produtos e preços antes da operação comercial. Não há emissão de nota fiscal, integração de transportadoras ou conciliação bancária.
- O financeiro usa as datas comerciais de Manaus. Recebimentos e estornos entram no extrato em suas respectivas datas. O resultado estimado desconta frete, custo e despesas. O estorno integral reverte o custo original e, se a peça não voltou ao estoque, registra a perda correspondente. Uma informação histórica insuficiente aparece como pendência de conferência. O filtro por mês e os arquivos CSV usam as mesmas regras do extrato.
- A versão foi feita para uma loja pequena: até 1.000 produtos, 5.000 pedidos e um documento de dados de até 8 MB. Os últimos 500 eventos de atividade e 2.000 movimentos de estoque ficam no painel. Para maior volume, migre os registros para tabelas normalizadas e mantenha um histórico completo separado.
- A exportação JSON contém registros e referências de imagens. O backup ZIP inclui os registros e os arquivos das imagens e permite restaurar uma cópia local para conferência.
- A atualização do catálogo aparece na próxima leitura da vitrine. Use o botão Atualizar dados no painel para buscar alterações de outra sessão.
- O primeiro acesso, os convites e a recuperação de senha dependem da entrega de e-mail pelo Supabase. Configure o SMTP da loja para entregar mensagens a toda a equipe e acompanhe as cotas de envio.

## WhatsApp do checkout

A Edge Function `POST /whatsapp-requests` aceita até 30 variações e 12 KB por envio e devolve somente a referência. O servidor recalcula preços e disponibilidade. A fila aceita até oito inclusões por origem e 120 no total por hora, com até 200 solicitações pendentes. O controle usa uma assinatura da origem de rede. Cliques repetidos com a mesma chave retornam a referência original. Após o registro, a vitrine permite reabrir a conversa ou iniciar outra solicitação com as mesmas peças. A conversão e a reserva usam a mesma transação versionada. Em `?demo=1`, a fila usa o IndexedDB daquele navegador.

Em **Configurações → Canais de venda**, a gerência pode alterar o WhatsApp que recebe os pedidos e o perfil do Instagram exibido na vitrine. Salve um campo vazio para desativar esse canal. A vitrine usa o número de `public/runtime.js` até que a gerência configure o WhatsApp pela primeira vez. Telefone interno, e-mail de contato e endereço ficam em **Loja** e são privados.

Em **Estoque**, a prévia mostra quantas variações ativas entram em alerta com o limite digitado. Em **Minha conta**, a gerência pode consultar o e-mail utilizado na sessão, solicitar um link para redefinir a senha e sair. Cada seção editável tem salvamento e descarte independentes.

O link usa `wa.me` com mensagem codificada. O subtotal vem dos preços e variantes disponíveis no catálogo carregado, nunca dos preços gravados na sacola. Frete e valor final são confirmados pela loja. Nome e observações são opcionais e ficam na fila privada após a confirmação do cliente. A referência permanece disponível para conversão durante sete dias. Na próxima inclusão, a fila descarta solicitações vencidas e conversões com mais de uma hora desde o registro. O pedido convertido guarda a referência no histórico. A sacola fica no navegador. O botão de contato direto continua disponível quando a fila está cheia ou o registro falha.

## Identidade e fotografias

A imagem `public/images/griff-original.jpg` foi fornecida pelo usuário e preservada. Ela tem 150 × 150 pixels; substitua por uma versão maior quando disponível. As fotografias ilustrativas vêm do Unsplash; as origens estão em `scripts/fetch-images.mjs`.

A ideia inicial veio do projeto [MERN-Stack-eCommerce-App, de ahmedsemih](https://github.com/ahmedsemih/MERN-Stack-eCommerce-App). Esta implementação foi criada do zero; o backend desta versão utiliza Supabase.


### Backup e restauração isolada

Na gerência, abra **Configurações → Backup e exportação → Baixar backup completo**. Guarde o ZIP fora da hospedagem pública. Ele inclui o estado operacional da loja e os binários das imagens do catálogo, da biblioteca e dos banners, com verificação SHA-256. O botão **Verificar um backup** lê o arquivo localmente e informa os totais encontrados. O backup é manual. As identidades e as permissões da equipe permanecem no Supabase e podem ser administradas no painel da loja em **Configurações → Equipe**. O ZIP operacional não inclui contas, credenciais ou permissões.

Para restaurar e conferir em outro computador com Node.js 22 ou superior, use o código desta versão e uma pasta privada cujo destino ainda não exista:

```sh
npm ci
npm run build
npm run backup:restore -- "/caminho/griff-backup.zip" "/caminho/loja-restaurada"
npm run backup:preview -- "/caminho/loja-restaurada"
```

Abra o endereço local impresso no terminal. Em **Pedidos**, **Estoque**, **Clientes** e **Imagens**, a conferência usa os registros e fotos recuperados. A pasta contém o painel em modo de leitura, as imagens e `recovery-state.json` com as referências locais. O ZIP também preserva o estado original em `state.json`. Use Ctrl+C para encerrar. O painel de conferência atende apenas no próprio computador. Mantenha os arquivos de recuperação fora de Git e GitHub Pages.


### Separação, despacho e estoque

Na **Visão geral**, os atalhos **Pagos a separar**, **Aguardando pagamento** e **Estoque baixo** abrem a fila correspondente. No pedido em preparação, preencha o código de rastreio quando houver e use **Marcar como enviado**. O detalhe guarda a data e a conta que registrou o despacho.

Em **Estoque**, o saldo físico inclui as unidades reservadas ainda na loja e as peças arquivadas. O saldo vendável considera as unidades livres dos produtos ativos. A exportação usa a busca e o filtro da lista.

No cadastro de roupas, organize as fotos e preencha as medidas reais para os tamanhos da peça. O link da ficha pode ser compartilhado mesmo quando a peça está esgotada.
