// Exportações de dados integrais: o código da sessão operacional e o cargo de
// diretor ativo são verificados no banco antes da leitura e geração do CSV.
// Implantação: supabase functions deploy exportacao-csv --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2';
import { criarHandler } from './handler.js';

Deno.serve(criarHandler({
  criarCliente: createClient,
  env: (nome: string) => Deno.env.get(nome) ?? ''
}));
