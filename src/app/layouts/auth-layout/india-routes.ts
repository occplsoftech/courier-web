/** A city on the sign-in map, in the coordinates of assets/images/india-map.svg, with its arrow from Pune. */
export interface MapCity {
  name: string; x: number; y: number;
  labelX: number; labelY: number; anchor: 'start' | 'middle' | 'end';
  /** The arrow's curve and its head; Mumbai is too close to Pune for one. */
  line?: string; head?: string;
}

/** The same cities as the network map on the OCCPL website. */
export const INDIA_CITIES: MapCity[] = [
  { name: 'Mumbai', x: 99, y: 429, labelX: 89, labelY: 433.5, anchor: 'end' },
  { name: 'Delhi', x: 187, y: 212, labelX: 197, labelY: 216.5, anchor: 'start',
    line: 'M125.9 430.0Q196 318 188.6 230.9',
    head: 'M187.7 220.0L194.2 230.5L183.0 231.4z' },
  { name: 'Kolkata', x: 421, y: 351, labelX: 431, labelY: 355.5, anchor: 'start',
    line: 'M128.3 431.9Q262 300 402.9 345.2',
    head: 'M413.4 348.6L401.2 350.5L404.6 339.9z' },
  { name: 'Chennai', x: 253, y: 562, labelX: 263, labelY: 566.5, anchor: 'start',
    line: 'M131.1 445.7Q214 478 245.0 544.8',
    head: 'M249.6 554.7L239.9 547.1L250.1 542.4z' },
  { name: 'Bengaluru', x: 197, y: 564, labelX: 187, labelY: 568.5, anchor: 'end',
    line: 'M122.3 453.6Q140 520 182.0 552.4',
    head: 'M190.7 559.1L178.5 556.8L185.4 548.0z' },
  { name: 'Hyderabad', x: 215, y: 467, labelX: 225, labelY: 471.5, anchor: 'start',
    line: 'M131.8 438.5Q165 432 199.4 456.1',
    head: 'M208.4 462.4L196.2 460.7L202.6 451.5z' },
  { name: 'Ahmedabad', x: 92, y: 341, labelX: 82, labelY: 345.5, anchor: 'end',
    line: 'M110.1 431.5Q76 395 86.6 359.2',
    head: 'M89.7 348.7L92.0 360.8L81.2 357.6z' },
  { name: 'Guwahati', x: 490, y: 273, labelX: 490, labelY: 262, anchor: 'middle',
    line: 'M126.3 430.3Q280 205 471.9 267.1',
    head: 'M482.4 270.5L470.2 272.5L473.6 261.8z' },
  { name: 'Jaipur', x: 160, y: 262, labelX: 150, labelY: 266.5, anchor: 'end',
    line: 'M118.1 428.0Q112 340 150.0 278.2',
    head: 'M155.8 268.8L154.8 281.1L145.3 275.2z' },
  { name: 'Nagpur', x: 225, y: 385, labelX: 235, labelY: 389.5, anchor: 'start',
    line: 'M131.6 437.6Q182 424 210.9 397.8',
    head: 'M219.1 390.4L214.7 401.9L207.2 393.6z' }
];
