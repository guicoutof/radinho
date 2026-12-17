// Precisa ser o primeiro import do app.
//
// O Zod 4 testa `new Function` para compilar validadores mais rápidos. A CSP
// proíbe eval: o teste falha em silêncio, mas o navegador registra uma
// violação de CSP. O teste roda quando os schemas são criados, durante os
// imports, então a configuração tem que vir antes de qualquer schema.

import { z } from "zod";

z.config({ jitless: true });
