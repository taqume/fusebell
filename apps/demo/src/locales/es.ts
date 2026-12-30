import type { Message } from "./tr.js";

/** Spanish, addressed to `tú`. */
export const es: Record<Message, string> = {
  "Fusebell: Hacked Wallet. Refused Thief.": "Fusebell: billetera hackeada, ladrón rechazado",
  "Skip to the replay": "Ir a la reconstrucción",

  Sections: "Secciones",
  Replay: "El robo",
  "Break the proof": "Rompe la prueba",
  "Check a package": "Revisa un paquete",
  "Your vault": "Tu bóveda",
  Status: "Estado",
  Menu: "Menú",
  Language: "Idioma",

  "Hacked wallet.": "Billetera hackeada.",
  "Refused thief.": "Ladrón rechazado.",
  "When thieves hijack a wallet's code, a bot proves it on Stellar. From then on, accounts that watch it ask for a second device before they pay anyone new.":
    "Cuando unos ladrones secuestran el código de una billetera, un bot lo demuestra en Stellar. Desde ese momento, las cuentas que lo vigilan piden un segundo dispositivo antes de pagar a alguien nuevo.",
  "No wallet needed. Runs on Stellar testnet.": "No necesitas billetera. Funciona en la testnet de Stellar.",
  Copy: "Copiar",
  Copied: "Copiado",
  "Select it to copy": "Selecciónalo para copiar",
  "It rings when a hijack is proven": "Suena cuando se demuestra un ataque",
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

  "Both accounts allow 3,000. We set the daily limit to 4,000, so only the proof can stop it.":
    "Ambas cuentas permiten 3.000. Pusimos el límite diario en 4.000: solo la prueba lo detiene.",
  "The contract verified npm's signature on @nx/devkit 21.5.0. nx's repository has no record of building it.":
    "El contrato verificó la firma de npm en @nx/devkit 21.5.0. El repositorio de nx no tiene registro de haberlo creado.",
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
  "Now steal it yourself": "Ahora róbalo tú",
  "You hold the key that was stolen in this run. It was made in this tab, and nobody else has it.":
    "Tienes la clave robada en esta ejecución. Se creó en esta pestaña y nadie más la tiene.",
  "To": "Para",
  "Amount in test XLM": "Cantidad en XLM de prueba",
  "Send with the stolen key": "Enviar con la clave robada",
  "Pay the landlord 200": "Pagar 200 al casero",
  "Close": "Cerrar",
  "The answer comes from the contracts on testnet.":
    "La respuesta viene de los contratos en testnet.",
  "Asking the vault": "Preguntando a la bóveda",
  "Paid. A saved recipient needs only one device.":
    "Pagado. Un destinatario guardado solo necesita un dispositivo.",
  "Refused on the ledger: {refusal}.": "Rechazado en la cadena: {refusal}.",
  "Refused before sending: {refusal}. This key alone pays nobody new.":
    "Rechazado antes de enviarse: {refusal}. Esta clave sola no paga a nadie nuevo.",
  "This is not a Stellar address. It starts with G or C and has 56 characters.":
    "Esto no es una dirección de Stellar. Empieza por G o C y tiene 56 caracteres.",
  "Enter an amount above 0, with at most 7 decimals.":
    "Escribe una cantidad mayor que 0, con 7 decimales como máximo.",
  "The vault does not hold that much.": "La bóveda no tiene tanto.",
  "This account does not exist on testnet.": "Esta cuenta no existe en testnet.",
  "The live run stopped. {reason} The recording works without the network.":
    "La ejecución en vivo se detuvo. {reason} La grabación funciona sin la red.",

  "seconds from release to proof": "segundos de la publicación a la prueba",
  "Nobody had approved this release of our own demo package. The watcher wakes as soon as npm lists a release, and nobody started it by hand.":
    "Nadie había aprobado esta versión de nuestro propio paquete de prueba. El vigilante despierta en cuanto npm publica una versión y nadie lo inició a mano.",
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

  "Scan my project": "Revisar mi proyecto",
  "Scan your project": "Revisa tu proyecto",
  "Its lock file names every package you install. The file stays in your browser. Only the package names go to npm.":
    "Su archivo de bloqueo nombra cada paquete que instalas. El archivo se queda en tu navegador. A npm solo llegan los nombres de los paquetes.",
  "Lock file": "Archivo de bloqueo",
  "Drop or paste package-lock.json, pnpm-lock.yaml or yarn.lock here":
    "Suelta o pega aquí package-lock.json, pnpm-lock.yaml o yarn.lock",
  "Choose the file": "Elegir el archivo",
  "Try it with Fusebell's own lock file": "Probar con el archivo de Fusebell",
  "Nothing scanned yet": "Aún no se ha revisado nada",
  "Better wait": "Mejor esperar",
  "Younger than 72 hours, not npm's file, or an open incident on Stellar.":
    "Tiene menos de 72 horas, no es el archivo de npm o tiene un incidente abierto en Stellar.",
  "Approved by its team on Stellar": "Aprobado por su equipo en Stellar",
  "Two teammates signed for exactly this file before npm listed it.":
    "Dos miembros firmaron exactamente este archivo antes de que npm lo publicara.",
  "Fusebell can watch it": "Fusebell puede vigilarlo",
  "Its releases carry a signed publish record. For the others, a missing record says nothing.":
    "Sus versiones llevan un registro de publicación firmado. En las demás, que falte no significa nada.",
  "Past hijacks that fit your ranges": "Ataques pasados que encajan en tus rangos",
  "npm has removed them. This does not say you installed one. It changes nothing in the result above.":
    "npm los retiró. No significa que hayas instalado uno y no cambia el resultado de arriba.",
  "{id} is in your lock file": "{id} está en tu archivo de bloqueo",
  "{id}, {day}. You have {locked}": "{id}, {day}. Tú tienes {locked}",
  "Stop": "Detener",
  "The same rules in your terminal and in CI.": "Las mismas reglas en tu terminal y en CI.",
  "{id} does not come from npm's registry": "{id} no viene de npm",
  "{id} is not on npm": "{id} no está en npm",
  "{id}: npm lists another file": "{id}: npm muestra otro archivo",
  "{id} is {hours} hours old": "{id} tiene {hours} horas",
  "{id}: {accounts} Stellar accounts claim it":
    "{id}: {accounts} cuentas de Stellar dicen que es suyo",
  "{id}: its team's record on Stellar cannot be read":
    "{id}: no se puede leer el registro de su equipo en Stellar",
  "{id}: npm links it to another account": "{id}: npm lo vincula a otra cuenta",
  "{id} has an open incident on Stellar": "{id} tiene un incidente abierto en Stellar",
  "{id} was reported on Stellar": "{id} fue denunciado en Stellar",
  "{id}: its team did not approve this file on Stellar in time":
    "{id}: su equipo no aprobó a tiempo este archivo en Stellar",
  "Asking npm: {done} of {total} packages": "Preguntando a npm: {done} de {total} paquetes",
  "npm did not answer for every package. {answered} are checked.":
    "npm no respondió por todos los paquetes. {answered} están revisados.",
  "{answered} packages checked, but Stellar does not answer. Approvals and incidents are missing.":
    "{answered} paquetes revisados, pero Stellar no responde. Faltan las aprobaciones y los incidentes.",
  "1 package checked": "1 paquete revisado",
  "{answered} packages checked": "{answered} paquetes revisados",
  "Check the other {waiting}": "Revisar los otros {waiting}",
  "Reading the lock file": "Leyendo el archivo de bloqueo",
  "This file is larger than 10 MB.": "Este archivo pesa más de 10 MB.",
  "This is no lock file of npm 7, pnpm 8 or Yarn, or of a later version.":
    "Esto no es un archivo de bloqueo de npm 7, pnpm 8 o Yarn, ni de una versión posterior.",
  "{answered} packages checked. This yarn.lock has no npm digests, so names and versions were compared.":
    "{answered} paquetes revisados. Este yarn.lock no tiene los resúmenes de npm, así que se compararon nombres y versiones.",
  "This lock file names no packages.": "Este archivo de bloqueo no nombra ningún paquete.",
  "{without} of {packages} npm packages built on Stellar's SDK have no signed publish record on their latest release.":
    "{without} de {packages} paquetes de npm hechos con el SDK de Stellar no tienen registro de publicación firmado en su última versión.",
  "Measured on {day}": "Medido el {day}",
  "Package name": "Nombre del paquete",
  Check: "Revisar",
  Examples: "Ejemplos",
  "Reads npm's public data. Package files are never downloaded.":
    "Lee los datos públicos de npm. Nunca descarga archivos de paquetes.",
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

  "Put a bounty on your own compromise": "Ponle recompensa a tu propio hackeo",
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
  "A real npm release: from its listing to a refused thief in {seconds} seconds":
    "Una versión real de npm: de su publicación al ladrón rechazado en {seconds} segundos",
  "Your keys, our test money. Build a vault with two devices, hack the package it follows, and unlock it again. It takes about three minutes, also on a phone.":
    "Tus claves, nuestro dinero de prueba. Construye una bóveda con dos dispositivos, hackea el paquete que sigue y vuelve a desbloquearla. Son unos tres minutos, también en el teléfono.",
  "Package it follows": "Paquete que sigue",
  "Backup": "Respaldo",
  "None": "Ninguno",
  "Not chosen": "Sin elegir",
  "More": "Más",
  "Trial key of this tab": "Clave de prueba de esta pestaña",
  "Its key was in a tab that is closed": "Su clave estaba en una pestaña cerrada",
  "Locked": "Bloqueada",
  "@nx/devkit: quiet": "@nx/devkit: en calma",
  "@nx/devkit: hacked": "@nx/devkit: hackeado",
  "@nx/devkit: closed again": "@nx/devkit: incidente cerrado",
  "Next, approve with your passkey {name}.": "Ahora aprueba con tu passkey {name}.",
  "Open the approval page": "Abrir la página de aprobación",
  "Saved recipient": "Destinatario guardado",
  "Someone new": "Alguien nuevo",
  "Pick your first key": "Elige tu primera clave",
  "This key pays small amounts alone. Varial signs with your own Stellar key, set to Test Net, and none of your money moves. A trial key needs no wallet and lives only in this tab.":
    "Esta clave paga sola cantidades pequeñas. Varial firma con tu propia clave de Stellar, en Test Net, y tu dinero no se mueve. Una clave de prueba no necesita monedero y solo vive en esta pestaña.",
  "Use a trial key": "Usar una clave de prueba",
  "Add your second device": "Añade tu segundo dispositivo",
  "A separate page opens and asks for your fingerprint, face or security key. Then build the vault: we put in 2,000 test XLM.":
    "Se abre otra página y pide tu huella, tu rostro o tu llave de seguridad. Después construye la bóveda: ponemos 2.000 XLM de prueba.",
  "A backup is a third device. With it you can replace a lost one, and without it nobody can.":
    "Un respaldo es un tercer dispositivo. Con él puedes reemplazar uno perdido, y sin él nadie puede.",
  "Your second device is {name}.": "Tu segundo dispositivo es {name}.",
  "Your backup is {name}.": "Tu respaldo es {name}.",
  "Add a backup first": "Añadir antes un respaldo",
  "Hack the package": "Hackea el paquete",
  "Your vault follows the package @nx/devkit, in a record made for you alone. Report it as hacked, and see what a thief with your first key can still do.":
    "Tu bóveda sigue el paquete @nx/devkit en un registro hecho solo para ti. Repórtalo como hackeado y mira qué puede hacer aún un ladrón con tu primera clave.",
  "Report the hack": "Reportar el hackeo",
  "The incident is on Stellar.": "El incidente está en Stellar.",
  "50 to someone new, one device: refused before sending.":
    "50 a alguien nuevo, un dispositivo: rechazado antes de enviarse.",
  "50 to the saved recipient, one device: paid.":
    "50 al destinatario guardado, un dispositivo: pagado.",
  "Unlock the vault": "Desbloquea la bóveda",
  "The package's team closes the incident. Then both devices unlock the vault.":
    "El equipo del paquete cierra el incidente. Después, ambos dispositivos desbloquean la bóveda.",
  "If a device was stolen, replace it first. Payments that it signed in advance would work again after the unlocking.":
    "Si te robaron un dispositivo, reemplázalo primero. Los pagos que firmó por adelantado volverían a valer tras el desbloqueo.",
  "Unlock with both devices": "Desbloquear con ambos dispositivos",
  "Unlocked.": "Desbloqueada.",
  "That is Fusebell: the stolen key alone reached nobody new, the rent was still paid, and you never lost control.":
    "Eso es Fusebell: la clave robada sola no pagó a nadie nuevo, el alquiler se pagó igual y nunca perdiste el control.",
  "Lost a device?": "¿Perdiste un dispositivo?",
  "Read the list": "Leer la lista",
  "Nothing waits.": "No hay nada en espera.",
  "Replace a lost device": "Reemplazar un dispositivo perdido",
  "The two devices that are left add a new one, then remove the lost one. This works while the vault is locked too.":
    "Los dos dispositivos que quedan añaden uno nuevo y luego quitan el perdido. También funciona con la bóveda bloqueada.",
  "Replace it": "Reemplazarlo",
  "Two other devices have to sign for that. This vault has no backup.":
    "Para eso tienen que firmar otros dos dispositivos. Esta bóveda no tiene respaldo.",
  "The lost device can no longer sign. The new one is in its place.":
    "El dispositivo perdido ya no puede firmar. El nuevo ocupa su lugar.",
  "Forget this vault": "Olvidar esta bóveda",
  "Forget it": "Olvidarla",
  "This browser remembers the vault's addresses and no key. The passkeys stay in your password manager until you delete them there.":
    "Este navegador recuerda las direcciones de la bóveda y ninguna clave. Las passkeys quedan en tu gestor de contraseñas hasta que las borres allí.",
  "Continue": "Continuar",
  "Your vault is still there": "Tu bóveda sigue ahí",
  "One device is enough to cancel a payment, also after the other one was stolen. Cancelling everything takes both.":
    "Para cancelar un pago basta un dispositivo, incluso si te robaron el otro. Cancelarlo todo exige ambos.",
  "Varial is not installed in this browser. Use a trial key, or get Varial at":
    "Varial no está instalado en este navegador. Usa una clave de prueba o consigue Varial en",
  "This took longer than five minutes, so the signatures ran out. Nothing was paid or changed. Start again.":
    "Esto tardó más de cinco minutos y las firmas caducaron. No se pagó ni cambió nada. Empieza de nuevo.",
  "This needs two devices, and only one is left here. With a backup, you could replace the other one.":
    "Esto necesita dos dispositivos y aquí solo queda uno. Con un respaldo podrías reemplazar el otro.",
  "The vault paid someone new although it is locked.":
    "La bóveda pagó a alguien nuevo aunque está bloqueada.",
  "The key of this package's team was in the tab that you closed, so nobody can close its incident. Both devices together still pay everyone. Forget this vault to start a new one.":
    "La clave del equipo de este paquete estaba en la pestaña que cerraste, así que nadie puede cerrar su incidente. Ambos dispositivos juntos aún pagan a todos. Olvida esta bóveda para empezar otra.",
  "Balance in test XLM": "Saldo en XLM de prueba",
  "First device": "Primer dispositivo",
  "Second device": "Segundo dispositivo",
  "To someone new, one device": "A alguien nuevo, un dispositivo",
  "Not created": "Sin crear",
  "No vault yet": "Aún sin bóveda",
  Passkey: "Passkey",
  "100 a day": "100 al día",
  Paid: "Pagado",
  "Connect Varial": "Conectar Varial",
  "First device:": "Primer dispositivo:",
  "A separate page opens and asks for your fingerprint, face or security key.":
    "Se abre otra página y pide tu huella, tu rostro o tu llave de seguridad.",
  "Create passkey": "Crear passkey",
  "Build the vault": "Construir la bóveda",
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
  "The vault refuses: 500 is above the daily limit of 100 for one device.":
    "La bóveda lo rechaza: 500 supera el límite diario de 100 para un dispositivo.",
  "The vault refuses: a package it watches has an incident.":
    "La bóveda lo rechaza: un paquete que vigila tiene un incidente.",
  "The vault refuses: a package it watches has an open incident. Until it is closed, cancel one payment at a time.":
    "La bóveda lo rechaza: un paquete que vigila tiene un incidente abierto. Hasta que se cierre, cancela los pagos uno por uno.",
  "The vault refuses: this payment does not wait any more.":
    "La bóveda lo rechaza: este pago ya no está en espera.",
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
  "{count} earlier ones": "{count} anteriores",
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
