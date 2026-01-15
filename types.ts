
export type PhotoType = 'caja' | 'equipo' | 'contador';

export interface PhotoRecord {
  id: string;
  type: PhotoType;
  dataUrl: string;
  timestamp: number;
}

export interface InventoryItem {
  id: number;
  uuid: string; // Identificador universal para sincronización
  marca: string;
  modelo: string;
  serieCaja: string;
  serieEquipo: string;
  coincide: boolean;
  contadorInicial: number;
  estadoFisico: 'OK' | 'OBSERVADO';
  accesoriosCompletos: boolean;
  pruebaFuncional: boolean;
  tonerInstalado: boolean;
  cablePoderOriginal: boolean;
  bandejasCompletas: boolean;
  sinDanos: boolean;
  copiaPrueba: boolean;
  areaDestino: string;
  observaciones: string;
  fechaRegistro: string;
  fotos: PhotoRecord[];
}

export enum AppTab {
  NEW_RECORD = 'new',
  HISTORY = 'history',
  DETAIL = 'detail'
}
