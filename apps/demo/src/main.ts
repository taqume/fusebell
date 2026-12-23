import "./style.css";
import { startLookup } from "./lookup.js";
import { startProof } from "./proof.js";
import { startReplay } from "./replay.js";
import { startStatus } from "./status.js";
import { startVault } from "./vault.js";

startReplay();
startProof();
startLookup();
startVault();
startStatus();
