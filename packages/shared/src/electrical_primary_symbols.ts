import {readCadSymbolLibrary} from "./cad_symbol_library.js";
import data from "./electrical_primary_symbols.json" with {type:"json"};
export const primarySymbols=readCadSymbolLibrary(data);
