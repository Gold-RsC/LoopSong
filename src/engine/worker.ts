import * as Comlink from 'comlink'
import { EngineHost } from './host'

Comlink.expose(new EngineHost())
