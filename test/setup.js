// Se carga antes que los tests (ver .mocharc.json). Cada archivo de tests levanta su propia base
// en memoria; si una corrida anterior se cortó a la mitad, sus carpetas quedaron en el disco.
// Antes de empezar se borran las que ya no usa ningún proceso.
import { limpiarBasesAbandonadas } from '../scripts/mongo-memoria.js';

export const mochaHooks = {
  async beforeAll() {
    await limpiarBasesAbandonadas();
  },
};
