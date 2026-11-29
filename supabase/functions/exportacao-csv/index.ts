// Exportações de dados integrais: a autorização Supabase Auth e o cargo de
// diretor são verificados dentro do handler antes de qualquer leitura ou download.
// Implantação: supabase functions deploy exportacao-csv --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2';
import { criarHandler } from './handler.js';

Deno.serve(criarHandler({
  criarCliente: createClient,
  env: (nome: string) => Deno.env.get(nome) ?? ''
}));
