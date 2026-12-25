/** Distancia en el plano sin reservar memoria: Math.hypot crea un objeto por llamada y se usa muchas veces por cuadro (recolector de basura). */
export const hyp = (a: number, b: number): number => Math.sqrt(a * a + b * b);
