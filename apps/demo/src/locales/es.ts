import type { Message } from "./tr.js";

/** Spanish, addressed to `tú`. */
export const es: Record<Message, string> = {
  "Fusebell: Put a Bounty on Your Own Compromise": "Fusebell: ponle recompensa a tu propio hackeo",
  "Put a bounty on your own compromise. The first bot to prove a hijacked npm release on Stellar gets paid, and the wallet's accounts ask for a second device.":
    "Ponle recompensa a tu propio hackeo. El primer bot que demuestra en Stellar una versión de npm secuestrada cobra, y las cuentas de la billetera piden un segundo dispositivo.",
  "Skip to the replay": "Ir a la reconstrucción",

  Sections: "Secciones",
  Replay: "El robo",
  "Break the proof": "Rompe la prueba",
  "Check a package": "Revisa un paquete",
  "Your vault": "Tu bóveda",
  Status: "Estado",
  Menu: "Menú",
  Language: "Idioma",

  "Put a bounty on your own compromise": "Ponle recompensa a tu propio hackeo",
  "When someone publishes a wallet's code on npm without its team, the first bot to prove it on Stellar earns the bounty. From then on, smart accounts that watch the package ask for a second device before they pay anyone new.":
    "Si alguien publica en npm el código de una billetera sin su equipo, el primer bot que lo demuestra en Stellar gana la recompensa. Desde ese momento, las cuentas inteligentes que vigilan el paquete piden un segundo dispositivo antes de pagar a alguien nuevo.",
  "Watch a theft get refused": "Mira cómo se rechaza un robo",
  Copy: "Copiar",
  Copied: "Copiado",
  "Select it to copy": "Selecciónalo para copiar",
  "Ring the bell": "Toca la campana",
  "You rang it for free. A thief's release costs the bot {fee} XLM to report, and it needs npm's signature.":
    "A ti te salió gratis. Al bot le cuesta {fee} XLM denunciar la versión de un ladrón, y necesita la firma de npm.",

  "One stolen key, two accounts": "Una clave robada, dos cuentas",
  "Recorded testnet run, {day}": "Ejecución grabada en testnet, {day}",
  "Live on testnet": "En vivo en testnet",
  "Balances in test XLM, rounded": "Saldos en XLM de prueba, redondeados",
  "Steps of the run": "Pasos de la ejecución",
  "Without Fusebell": "Sin Fusebell",
  "With Fusebell": "Con Fusebell",
  "User's balance": "Saldo",
  Thief: "Ladrón",
  Landlord: "Casero",
  "Bot's bounty": "Recompensa del bot",
  "npm's signature": "Firma de npm",
  "To pay someone new": "Para pagar a alguien nuevo",
  "Thief's transfer of 3,000": "Transferencia de 3.000 del ladrón",
  "One device": "Un dispositivo",
  "Two devices": "Dos dispositivos",
  "Not sent yet": "Aún sin enviar",
  Stolen: "Robado",
  Refused: "Rechazada",
  Transaction: "Transacción",
  "Transaction: {step}": "Transacción: {step}",

  "The thief has the user's key": "El ladrón tiene la clave del usuario",
  "The thief has the key": "El ladrón tiene la clave",
  "A bot brings npm's signature": "Un bot trae la firma de npm",
  "A bot proves the hijack": "Un bot demuestra el ataque",
  "Without Fusebell, the money is gone": "Sin Fusebell, el dinero se fue",
  "3,000 stolen": "3.000 robados",
  "The thief sends 3,000 to a new address.": "El ladrón envía 3.000 a una dirección nueva.",
  "With Fusebell, the transfer is refused": "Con Fusebell, se rechaza",
  "Rent still goes out": "El alquiler se paga igual",
  "The rent still goes out": "El alquiler se paga igual",
  "The bot is paid": "El bot cobra",
  "The bot gets paid": "El bot cobra",

  "At this moment, a transfer of 3,000 is valid on both accounts.":
    "En este momento, una transferencia de 3.000 es válida en ambas cuentas.",
  "The contract verifies npm's real signature on @nx/devkit 21.5.0.":
    "El contrato verifica la firma real de npm sobre @nx/devkit 21.5.0.",
  "Same key, same amount, signed before the proof. Anyone new now needs the second device.":
    "La misma clave y el mismo importe, firmados antes de la prueba. Pagar a alguien nuevo exige ahora el segundo dispositivo.",
  "The landlord is a saved recipient, so one device is enough.":
    "El casero es un destinatario guardado, así que basta un dispositivo.",
  "Nobody disproved the claim in time, so the bounty goes to the bot.":
    "Nadie refutó la denuncia a tiempo, así que la recompensa va al bot.",
  "A fresh run makes new accounts in your browser, without a wallet, in about a minute.":
    "Una ejecución nueva crea cuentas en tu navegador, sin billetera, en cerca de un minuto.",

  "Play the thief": "Haz de ladrón",
  "Let a bot prove the hijack": "Que un bot demuestre el ataque",
  "Steal without Fusebell": "Robar sin Fusebell",
  "Steal with Fusebell": "Robar con Fusebell",
  "Pay the rent": "Pagar el alquiler",
  "Run it fresh on testnet": "Ejecutarlo de nuevo en testnet",
  "Play the recording again": "Repetir la grabación",
  "The thief took 3,000 without Fusebell and nothing from the vault.":
    "El ladrón se llevó 3.000 sin Fusebell y nada de la bóveda.",
  "The thief took 3,000 without Fusebell and nothing from the vault. A fresh run takes about a minute.":
    "El ladrón se llevó 3.000 sin Fusebell y nada de la bóveda. Una ejecución nueva tarda cerca de un minuto.",
  "Creating accounts, a vault and a bounty. This takes about half a minute.":
    "Creando cuentas, una bóveda y una recompensa. Tarda cerca de medio minuto.",
  "The claim is open. Anyone could disprove it now, so the bot waits 20 seconds for its money.":
    "La denuncia está abierta. Ahora cualquiera podría refutarla, por eso el bot espera 20 segundos su dinero.",
  "Done. The thief took 3,000 without Fusebell and nothing from the vault. Every step links to its transaction.":
    "Listo. El ladrón se llevó 3.000 sin Fusebell y nada de la bóveda. Cada paso enlaza a su transacción.",
  "The live run stopped. {reason} The recording works without the network.":
    "La ejecución en vivo se detuvo. {reason} La grabación funciona sin la red.",

  "seconds from release to proof": "segundos de la publicación a la prueba",
  "Nobody had approved this release of our own demo package. The watcher wakes once a minute, and nobody started it by hand.":
    "Nadie había aprobado esta versión de nuestro propio paquete de prueba. El vigilante despierta una vez por minuto y nadie lo inició a mano.",
  "Play it in real time": "Verlo a velocidad real",
  "See the report on Stellar": "Ver la denuncia en Stellar",
  "npm lists the release": "npm publica la versión",
  "The watcher seals npm's signature": "El vigilante sella la firma de npm",
  "The incident is on Stellar": "El incidente está en Stellar",

  "This is npm's real signature on axios 1.14.1, a hijacked release. Change any character, and the contract on testnet judges it again.":
    "Esta es la firma real de npm sobre axios 1.14.1, una versión secuestrada. Cambia cualquier carácter y el contrato en testnet la juzga de nuevo.",
  "Change one character": "Cambiar un carácter",
  "Use another package's signature": "Usar la firma de otro paquete",
  "Restore npm's signature": "Restaurar la firma de npm",
  "Edit it as text": "Editarla como texto",
  "Signed text: {text}": "Texto firmado: {text}",
  "Not asked yet": "Aún sin consultar",
  "Asking the contract": "Consultando al contrato",
  Accepted: "Aceptada",
  "npm signed exactly this file of axios 1.14.1.":
    "npm firmó exactamente este archivo de axios 1.14.1.",
  "The contract's own words: {words}": "En palabras del contrato: {words}",
  "No answer": "Sin respuesta",
  "This is not a signature yet": "Esto aún no es una firma",
  "The contract takes 128 characters from 0 to 9 and a to f. This text has {count} characters.":
    "El contrato espera 128 caracteres de 0 a 9 y de a a f. Este texto tiene {count}.",
  "The contract gave no answer.": "El contrato no respondió.",
  "The contract could not check it: {reason}": "El contrato no pudo comprobarla: {reason}",

  "Start with what you do": "Empieza por lo que haces",
  "I install packages": "Instalo paquetes",
  "I ship a wallet": "Publico una billetera",
  "I hold money": "Guardo dinero",

  "{without} of {packages} npm packages built on Stellar's SDK have no signed publish record on their latest release.":
    "{without} de {packages} paquetes de npm hechos con el SDK de Stellar no tienen registro de publicación firmado en su última versión.",
  "Measured on {day}": "Medido el {day}",
  "Package name": "Nombre del paquete",
  Check: "Revisar",
  Examples: "Ejemplos",
  "Reads npm's public data. Package files are never downloaded.":
    "Lee los datos públicos de npm. Nunca descarga archivos de paquetes.",
  "In CI,": "En CI,",
  "stops a release that breaks its rules.": "detiene una versión que incumple sus reglas.",
  "Reading npm's public data": "Leyendo los datos públicos de npm",
  "of its releases have a signed publish record":
    "de sus versiones tienen registro de publicación firmado",
  "Can publish": "Pueden publicar",
  "{count} accounts: {names} and {more} more": "{count} cuentas: {names} y {more} más",
  "{count} accounts: {names}": "{count} cuentas: {names}",
  "1 account: {names}": "1 cuenta: {names}",
  Valid: "Válida",
  "Not valid or missing": "No válida o ausente",
  "Built by": "Compilado por",
  "npm does not say": "npm no lo dice",
  "{place}, GitHub's number {number}": "{place}, número {number} de GitHub",
  "Publish records": "Registros de publicación",
  "{recorded} of {stable} stable releases": "{recorded} de {stable} versiones estables",
  "Fusebell can watch it. On its last {releases} releases it would have raised no false alarm.":
    "Fusebell puede vigilarlo. En sus últimas {releases} versiones no habría dado ninguna falsa alarma.",
  "Fusebell can watch it. On its last {releases} releases it would have raised 1 false alarm.":
    "Fusebell puede vigilarlo. En sus últimas {releases} versiones habría dado 1 falsa alarma.",
  "Fusebell can watch it. On its last {releases} releases it would have raised {alarms} false alarms.":
    "Fusebell puede vigilarlo. En sus últimas {releases} versiones habría dado {alarms} falsas alarmas.",
  "Fusebell cannot watch it from outside: no release has a record, so a missing one says nothing.":
    "Fusebell no puede vigilarlo desde fuera: ninguna versión tiene registro, así que su ausencia no dice nada.",
  "Fusebell cannot watch it from outside yet: that needs {needed} releases since the first record, and there are {releases}.":
    "Fusebell aún no puede vigilarlo desde fuera: necesita {needed} versiones desde el primer registro y hay {releases}.",
  "Fusebell cannot watch it from outside: only {rate} of its last {releases} releases have a record, and that needs {needed}.":
    "Fusebell no puede vigilarlo desde fuera: solo el {rate} de sus últimas {releases} versiones tiene registro y se necesita el {needed}.",
  "npm has no package with this name. Check the spelling.":
    "npm no tiene ningún paquete con ese nombre. Revisa la ortografía.",
  "Not a valid package name.": "No es un nombre de paquete válido.",
  "npm does not list {release}.": "npm no muestra {release}.",
  "npm does not answer right now. Try again in a minute.":
    "npm no responde ahora. Inténtalo de nuevo en un minuto.",

  "Put a bounty on your releases": "Ponle recompensa a tus versiones",
  "Your team approves each release on Stellar. Whoever proves one that it did not is paid.":
    "Tu equipo aprueba cada versión en Stellar. Quien demuestre una que no aprobó, cobra.",
  "Read the setup": "Leer la instalación",
  "Two of three teammates approve": "Aprueban dos de tres compañeros",
  "One stolen npm account is not enough.": "Una cuenta de npm robada no basta.",
  "A bounty waits on Stellar": "Una recompensa espera en Stellar",
  "Any bot can claim it, with npm's own signature.":
    "Cualquier bot puede reclamarla con la firma de npm.",
  "Your users' accounts listen": "Las cuentas de tus usuarios escuchan",
  "After a proof, they ask for a second device.": "Tras una prueba, piden un segundo dispositivo.",

  "Your own vault": "Tu propia bóveda",
  "Your keys, our test money. Varial, formerly Freighter, is the first device. A passkey on a separate approval page is the second.":
    "Tus claves, nuestro dinero de prueba. Varial, antes Freighter, es el primer dispositivo. Una passkey en una página de aprobación aparte es el segundo.",
  "Balance in test XLM": "Saldo en XLM de prueba",
  "First device": "Primer dispositivo",
  "Second device": "Segundo dispositivo",
  "To someone new, one device": "A alguien nuevo, un dispositivo",
  "Payment of 500": "Pago de 500",
  "Not connected": "Sin conectar",
  "Not created": "Sin crear",
  "No vault yet": "Aún sin bóveda",
  Passkey: "Passkey",
  "100 a day": "100 al día",
  Paid: "Pagado",
  "Connect Varial": "Conectar Varial",
  "Your Stellar key becomes the first device. It only signs, so none of your money moves. Set Varial to Test Net.":
    "Tu clave de Stellar será el primer dispositivo. Solo firma, así que tu dinero no se mueve. Pon Varial en Test Net.",
  "First device:": "Primer dispositivo:",
  "Create the second device": "Crear el segundo dispositivo",
  "A separate page opens and asks for your fingerprint, face or security key.":
    "Se abre otra página y pide tu huella, tu rostro o tu llave de seguridad.",
  "Create passkey": "Crear passkey",
  "Second device: a passkey on the approval page.":
    "Segundo dispositivo: una passkey en la página de aprobación.",
  "Build the vault": "Construir la bóveda",
  "It holds 2,000 test XLM and watches @stellar/stellar-sdk. One device may send 100 a day to someone new.":
    "Guarda 2.000 XLM de prueba y vigila @stellar/stellar-sdk. Un dispositivo puede enviar 100 al día a alguien nuevo.",
  "Build vault": "Construir bóveda",
  "Your vault:": "Tu bóveda:",
  "Pay 500 test XLM": "Pagar 500 XLM de prueba",
  "This is above the daily limit, so someone new needs both devices. A saved recipient needs one.":
    "Supera el límite diario, así que alguien nuevo requiere ambos dispositivos. Un destinatario guardado, solo uno.",
  "To the saved recipient, one device": "Al destinatario guardado, un dispositivo",
  "To someone new, both devices": "A alguien nuevo, ambos dispositivos",
  "Paid 500 test XLM.": "Se pagaron 500 XLM de prueba.",
  "Announce a larger payment": "Anunciar un pago mayor",
  "One device may announce 500 to someone new. It waits 24 hours, so the owner can take it back.":
    "Un dispositivo puede anunciar 500 a alguien nuevo. Espera 24 horas, así que el dueño puede cancelarlo.",
  "Announce 500, one device": "Anunciar 500, un dispositivo",
  "Announced. Nothing is paid yet.": "Anunciado. Aún no se pagó nada.",
  "Working. This can take half a minute.": "En curso. Puede tardar medio minuto.",
  "Waiting payments": "Pagos en espera",
  "{amount} test XLM": "{amount} XLM de prueba",
  to: "a",
  "One device can send it from {time}": "Un dispositivo puede enviarlo desde el {time}",
  "Cancel it": "Cancelarlo",
  "Cancel everything waiting": "Cancelar todo lo que espera",
  "Read the list again": "Leer la lista de nuevo",
  "Cancelled. It can no longer be sent.": "Cancelado. Ya no se puede enviar.",
  "Everything that waited is cancelled.": "Todo lo que esperaba está cancelado.",
  "The waiting payments could not be read, so there may be some. You can still cancel all of them.":
    "No se pudieron leer los pagos en espera, así que puede haber alguno. Aun así puedes cancelarlos todos.",
  "A package your vault watches has an open incident. Until it is closed, cancel one payment at a time.":
    "Un paquete que vigila tu bóveda tiene un incidente abierto. Hasta que se cierre, cancela los pagos uno por uno.",
  "A cancellation needs both devices, so a thief with one of them cannot stop you.":
    "Cancelar exige ambos dispositivos, así que un ladrón con uno de ellos no puede impedírtelo.",
  "The vault refuses: 500 is above the daily limit of 100 for one device.":
    "La bóveda lo rechaza: 500 supera el límite diario de 100 para un dispositivo.",
  "The vault refuses: a package it watches has an incident.":
    "La bóveda lo rechaza: un paquete que vigila tiene un incidente.",
  "The vault refuses: a package it watches has an open incident. Until it is closed, cancel one payment at a time.":
    "La bóveda lo rechaza: un paquete que vigila tiene un incidente abierto. Hasta que se cierre, cancela los pagos uno por uno.",
  "The vault refuses: this payment does not wait any more.":
    "La bóveda lo rechaza: este pago ya no está en espera.",
  "Varial is not installed in this browser. Get it at varialwallet.com.":
    "Varial no está instalado en este navegador. Consíguelo en varialwallet.com.",
  "Varial did not share an address.": "Varial no compartió una dirección.",
  "Switch Varial to Test Net, then connect again.": "Cambia Varial a Test Net y vuelve a conectar.",
  "Varial did not sign.": "Varial no firmó.",
  "Transaction {hash} failed.": "La transacción {hash} falló.",
  "The browser blocked the approval window. Allow pop-ups for this site.":
    "El navegador bloqueó la ventana de aprobación. Permite ventanas emergentes para este sitio.",
  "The approval window was closed.": "Se cerró la ventana de aprobación.",
  "The approval page refused: {reason}.": "La página de aprobación lo rechazó: {reason}.",
  "The approval page does not load. Close its window and try again.":
    "La página de aprobación no carga. Cierra su ventana e inténtalo de nuevo.",

  "On watch right now": "De guardia ahora",
  Watchers: "Vigilantes",
  "Vercel, every minute": "Vercel, cada minuto",
  "GitHub Actions, every five minutes": "GitHub Actions, cada cinco minutos",
  "Watched packages": "Paquetes vigilados",
  "Proven incidents": "Incidentes demostrados",
  "on an earlier registry": "en un registro anterior",
  "Contracts on testnet": "Contratos en testnet",
  Registry: "Registro",
  "Account policy": "Política de cuenta",
  "Passkey verifier": "Verificador de passkeys",
  "Registry for the replay": "Registro de la reconstrucción",
  "None recorded when this page was built.": "No había ninguno al crear esta página.",
  "Asking testnet": "Consultando testnet",
  "Testnet does not answer right now": "Testnet no responde ahora",
  Watching: "Vigilando",
  Silent: "En silencio",
  "No sign of life yet": "Aún sin señales de vida",
  "seen {ago}": "visto {ago}",
  "less than a minute ago": "hace menos de un minuto",
  "{minutes} min ago": "hace {minutes} min",
  "{hours} h ago": "hace {hours} h",
  "Incident open": "Incidente abierto",
  "Claim open": "Denuncia abierta",
  "Quiet now": "En calma",
  "No incident so far": "Ningún incidente hasta hoy",
  "1 incident so far": "1 incidente hasta hoy",
  "{count} incidents so far": "{count} incidentes hasta hoy",
  "Fusebell proves that a release was not authorised, and protects smart accounts that carry its policy. It runs on Stellar testnet.":
    "Fusebell demuestra que una versión no fue autorizada y protege las cuentas inteligentes que llevan su política. Funciona en la testnet de Stellar.",
  "Source code": "Código fuente",
  "Threat model": "Modelo de amenazas",
  "npm package": "Paquete de npm",

  "This page could not load its next part. Reload it and try again.":
    "La página no pudo cargar su siguiente parte. Recárgala e inténtalo de nuevo.",
  "Stellar's testnet does not answer right now. Try again in a minute.":
    "La testnet de Stellar no responde ahora. Inténtalo de nuevo en un minuto.",
};
