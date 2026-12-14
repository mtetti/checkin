/* Conexão com o Supabase.
 * A chave "publishable" é pública por natureza e pode ficar no site:
 * as tabelas são fechadas e tudo passa pelas funções de supabase/schema.sql.
 * NUNCA coloque aqui a chave secreta (sb_secret / service_role).
 * Para voltar ao modo de teste sem servidor, deixe os dois campos vazios.
 */
window.CK_CONFIG = {
  supabaseUrl: 'https://djmdspukcxhtrrkzpycz.supabase.co',
  supabaseKey: 'sb_publishable_8zuTb6nWiGFZg6R3nM5KIA_0W4kpSf3'
};
