declare module 'jsts/org/locationtech/jts/operation/polygonize/Polygonizer.js' {
 export default class Polygonizer {
  add(geometry:unknown):void;
  getPolygons():{iterator():{hasNext():boolean;next():{getArea():number}}};
 }
}
