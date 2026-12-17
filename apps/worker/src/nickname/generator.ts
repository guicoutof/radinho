// Gerador de apelido `<Substantivo>-<Adjetivo>-<NN>` (seção 5.7 do LLD).
//
// Os adjetivos não variam em gênero, para combinar com qualquer substantivo
// ("Capivara-Lunar", "Tucano-Lunar"). Cada palavra tem no máximo 10 letras,
// então o apelido nunca passa de NICKNAME_MAX (10 + 1 + 10 + 1 + 2 = 24).

export const NOUNS: readonly string[] = [
  "Capivara", "Tucano", "Arara", "Jabuti", "Sabiá", "Tatu", "Quati", "Mico", "Onça", "Boto",
  "Lontra", "Preguiça", "Tamanduá", "Jacaré", "Siriema", "Ema", "Gavião", "Coruja", "Pinguim", "Golfinho",
  "Baleia", "Polvo", "Raposa", "Lobo", "Urso", "Panda", "Coala", "Lhama", "Alpaca", "Girafa",
  "Zebra", "Camelo", "Esquilo", "Coelho", "Ouriço", "Texugo", "Castor", "Foca", "Morsa", "Tartaruga",
  "Sapo", "Perereca", "Grilo", "Cigarra", "Abelha", "Joaninha", "Borboleta", "Vagalume", "Libélula", "Caracol",
  "Pavão", "Cisne", "Pelicano", "Flamingo", "Papagaio", "Periquito", "Canário", "Pardal", "Andorinha", "Gaivota",
  "Albatroz", "Falcão", "Condor", "Colibri", "Jaguar", "Puma", "Lince", "Tigre", "Leão", "Gato",
  "Cavalo", "Pônei", "Bode", "Ovelha", "Búfalo", "Alce", "Cervo", "Gazela", "Elefante", "Camaleão",
  "Iguana", "Lagarto", "Axolote", "Tubarão", "Arraia", "Piranha", "Pirarucu", "Ipê", "Pitanga", "Jabuticaba",
  "Caju", "Açaí", "Goiaba", "Pequi", "Guaraná", "Maracujá", "Cometa", "Planeta", "Vulcão", "Cacto",
  "Girassol", "Bambu", "Violão", "Pandeiro", "Tambor", "Sanfona", "Berimbau", "Cuíca", "Agogô", "Vinil",
];

export const ADJECTIVES: readonly string[] = [
  "Lunar", "Solar", "Estelar", "Polar", "Tropical", "Glacial", "Astral", "Boreal", "Austral", "Floral",
  "Feliz", "Veloz", "Audaz", "Tenaz", "Sagaz", "Capaz", "Voraz", "Azul", "Gentil", "Sutil",
  "Ágil", "Hábil", "Dócil", "Juvenil", "Cordial", "Leal", "Genial", "Legal", "Natural", "Musical",
  "Vital", "Central", "Brilhante", "Elegante", "Gigante", "Errante", "Vibrante", "Radiante", "Constante", "Distante",
  "Cintilante", "Dançante", "Flutuante", "Ondulante", "Pulsante", "Valente", "Contente", "Sorridente", "Reluzente", "Ardente",
  "Quente", "Paciente", "Potente", "Prudente", "Leve", "Livre", "Nobre", "Doce", "Breve", "Alegre",
  "Firme", "Grande", "Suave", "Forte", "Verde", "Celeste", "Silvestre", "Campestre", "Terrestre", "Cinza",
  "Lilás", "Jovem", "Sublime", "Rebelde", "Humilde", "Ímpar", "Exemplar", "Singular", "Popular", "Familiar",
  "Global", "Digital", "Original", "Especial", "Fenomenal", "Colossal", "Imortal", "Celestial", "Outonal", "Invernal",
  "Estival", "Matinal", "Vesperal", "Mineral", "Vegetal", "Coral", "Fiel", "Cortês", "Andante", "Viajante",
];

const NUMBER_MIN = 10;
const NUMBER_MAX = 99;

/** Inteiro uniforme em [0, n), sem viés de módulo. */
function randomInt(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    const value = buf[0]!;
    if (value < limit) return value % n;
  }
}

function pick<T>(list: readonly T[]): T {
  return list[randomInt(list.length)]!;
}

export function generateNickname(): string {
  const number = NUMBER_MIN + randomInt(NUMBER_MAX - NUMBER_MIN + 1);
  return `${pick(NOUNS)}-${pick(ADJECTIVES)}-${number}`;
}
