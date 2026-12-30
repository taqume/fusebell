/**
 * The page's texts in Turkish and Spanish. The English text is the key, so a text without a
 * translation does not compile. The site that opens this window has no say in the language: it
 * could pick one that its visitor cannot read.
 */

const TRANSLATIONS = {
  "Fusebell approvals": { tr: "Fusebell onayları", es: "Aprobaciones de Fusebell" },
  Language: { tr: "Dil", es: "Idioma" },
  "Waiting for the request": { tr: "İstek bekleniyor", es: "Esperando la solicitud" },
  "Nothing to approve": { tr: "Onaylanacak bir şey yok", es: "Nada que aprobar" },
  "This page opens by itself when a vault needs its second device.": {
    tr: "Bu sayfa, bir kasanın ikinci cihaza ihtiyacı olduğunda kendiliğinden açılır.",
    es: "Esta página se abre sola cuando una bóveda necesita su segundo dispositivo.",
  },

  // The passkey
  "Create the second device": { tr: "İkinci cihazı oluştur", es: "Crear el segundo dispositivo" },
  "Your passkey approves what one device may not do alone in your vault. It works only on this site.": {
    tr: "Geçiş anahtarın, kasanda tek cihazın yapamadıklarını onaylar. Yalnız bu sitede çalışır.",
    es: "Tu passkey aprueba lo que un solo dispositivo no puede hacer en tu bóveda. Solo funciona en este sitio.",
  },
  "Create passkey": { tr: "Geçiş anahtarı oluştur", es: "Crear passkey" },
  "Approve with passkey": { tr: "Geçiş anahtarıyla onayla", es: "Aprobar con passkey" },
  Reject: { tr: "Reddet", es: "Rechazar" },
  "Rejected on the approval page": {
    tr: "isteği sen geri çevirdin",
    es: "rechazaste la solicitud",
  },
  "The passkey was not used. Try again, or reject the request.": {
    tr: "Geçiş anahtarı kullanılmadı. Yeniden dene veya isteği reddet.",
    es: "No se usó la passkey. Inténtalo de nuevo o rechaza la solicitud.",
  },
  "The passkey failed: {reason}": {
    tr: "Geçiş anahtarı çalışmadı: {reason}",
    es: "La passkey falló: {reason}",
  },
  "this device uses a key type Stellar cannot check": {
    tr: "bu cihazın anahtar türünü Stellar doğrulayamıyor",
    es: "este dispositivo usa un tipo de clave que Stellar no puede verificar",
  },

  "Your passkey is on this device": {
    tr: "Geçiş anahtarın bu cihazda",
    es: "Tu passkey está en este dispositivo",
  },
  "Whoever steals or hacks this device may hold both keys of your vault. A phone or a security key is a better second device.": {
    tr: "Bu cihazı çalan veya ele geçiren kişi, kasanın iki anahtarına birden ulaşabilir. Telefon veya güvenlik anahtarı daha iyi bir ikinci cihazdır.",
    es: "Quien robe o hackee este dispositivo puede tener las dos claves de tu bóveda. Un teléfono o una llave de seguridad es un mejor segundo dispositivo.",
  },
  "Use another device": {
    tr: "Başka cihaz kullan",
    es: "Usar otro dispositivo",
  },
  "Keep this one": {
    tr: "Bunu kullan",
    es: "Conservar esta",
  },
  "This device already holds a passkey of the vault. Use another one.": {
    tr: "Bu cihazda kasanın bir geçiş anahtarı zaten var. Başka bir cihaz kullan.",
    es: "Este dispositivo ya tiene una passkey de la bóveda. Usa otro.",
  },
  "Fusebell vault, {time}": {
    tr: "Fusebell kasası, {time}",
    es: "Bóveda Fusebell, {time}",
  },
  "Its name is {name}.": {
    tr: "Adı: {name}.",
    es: "Se llama {name}.",
  },
  "Test the new device": {
    tr: "Yeni cihazı dene",
    es: "Probar el nuevo dispositivo",
  },
  "Nothing is paid and nothing changes. The signature only shows that this passkey works.": {
    tr: "Hiçbir ödeme yapılmaz, hiçbir şey değişmez. İmza yalnızca bu geçiş anahtarının çalıştığını gösterir.",
    es: "No se paga nada y nada cambia. La firma solo muestra que esta passkey funciona.",
  },
  "Sign the test": {
    tr: "Denemeyi imzala",
    es: "Firmar la prueba",
  },

  // What every request shows
  "Asked by": { tr: "İsteyen site", es: "Lo solicita" },
  "From vault": { tr: "Kasa", es: "Desde la bóveda" },
  Network: { tr: "Ağ", es: "Red" },
  "Valid for": {
    tr: "Kalan süre",
    es: "Válido durante",
  },
  "about {minutes} minutes": {
    tr: "yaklaşık {minutes} dakika",
    es: "unos {minutes} minutos",
  },
  "less than a minute": {
    tr: "bir dakikadan az",
    es: "menos de un minuto",
  },
  "Rule of the account": {
    tr: "Hesabın kuralı",
    es: "Regla de la cuenta",
  },
  "Checking the request": {
    tr: "İstek kontrol ediliyor",
    es: "Comprobando la solicitud",
  },
  "The request cannot be checked": {
    tr: "İstek kontrol edilemiyor",
    es: "No se puede comprobar la solicitud",
  },
  "Try again": {
    tr: "Yeniden dene",
    es: "Intentar de nuevo",
  },
  "You approved the same payment {minutes} minutes ago. If both arrive, both are paid.": {
    tr: "Aynı ödemeyi {minutes} dakika önce onayladın. İkisi de ulaşırsa ikisi de ödenir.",
    es: "Aprobaste el mismo pago hace {minutes} minutos. Si llegan los dos, se pagan los dos.",
  },
  "You approved the same payment less than a minute ago. If both arrive, both are paid.": {
    tr: "Aynı ödemeyi bir dakikadan kısa süre önce onayladın. İkisi de ulaşırsa ikisi de ödenir.",
    es: "Aprobaste el mismo pago hace menos de un minuto. Si llegan los dos, se pagan los dos.",
  },
  To: { tr: "Alıcı", es: "Para" },

  // The orders
  "Pay {amount} test XLM": { tr: "{amount} test XLM öde", es: "Pagar {amount} XLM de prueba" },
  "Compare the whole address with the one your recipient gave you.": {
    tr: "Adresin tamamını, alıcının sana verdiğiyle karşılaştır.",
    es: "Compara la dirección completa con la que te dio tu destinatario.",
  },
  "Announce a payment of {amount}": {
    tr: "{amount} tutarında bir ödeme duyur",
    es: "Anunciar un pago de {amount}",
  },
  "The amount is in your vault's token, read with seven decimals. After the waiting time, one device can send it.": {
    tr: "Tutar, kasanın token'ı cinsindendir ve yedi ondalıkla okunur. Bekleme süresi dolunca tek cihaz gönderebilir.",
    es: "El importe está en el token de tu bóveda, leído con siete decimales. Tras el tiempo de espera, un solo dispositivo puede enviarlo.",
  },
  "Cancel the waiting payment of {amount}": {
    tr: "Bekleyen {amount} tutarındaki ödemeyi iptal et",
    es: "Cancelar el pago en espera de {amount}",
  },
  "Was meant for": { tr: "Gideceği adres", es: "Iba destinado a" },
  "Nothing is paid. The payment leaves the queue, and one device can no longer send it. The amount is in your vault's token, read with seven decimals.": {
    tr: "Hiçbir ödeme yapılmaz. Ödeme sıradan çıkar ve tek cihaz artık onu gönderemez. Tutar, kasanın token'ı cinsindendir ve yedi ondalıkla okunur.",
    es: "No se paga nada. El pago sale de la cola y un solo dispositivo ya no puede enviarlo. El importe está en el token de tu bóveda, leído con siete decimales.",
  },
  "Save a recipient": { tr: "Bir alıcıyı kaydet", es: "Guardar un destinatario" },
  Recipient: { tr: "Alıcı", es: "Destinatario" },
  "From now on, one device can pay this address any amount, even during an incident.": {
    tr: "Bundan sonra tek cihaz, açık bir olay sırasında bile bu adrese her tutarı ödeyebilir.",
    es: "Desde ahora, un solo dispositivo puede pagar cualquier importe a esta dirección, incluso durante un incidente.",
  },
  "Unlock the vault and cancel what waits": {
    tr: "Kasanın kilidini aç ve bekleyenleri iptal et",
    es: "Desbloquear la bóveda y cancelar lo que espera",
  },
  "Incidents so far": { tr: "Bugüne kadarki olaylar", es: "Incidentes hasta ahora" },
  "Every payment that waits in the vault's queue is cancelled. If an incident locked the vault, one device can pay new recipients again. Stellar refuses this while an incident is open.": {
    tr: "Kasanın sırasında bekleyen her ödeme iptal edilir. Kasayı bir olay kilitlediyse, tek cihaz yeni alıcılara yeniden ödeme yapabilir. Olay açıkken Stellar bunu reddeder.",
    es: "Se cancelan todos los pagos que esperan en la cola de la bóveda. Si un incidente la bloqueó, un solo dispositivo puede volver a pagar a destinatarios nuevos. Stellar lo rechaza mientras haya un incidente abierto.",
  },

  "Forget a saved recipient": {
    tr: "Kayıtlı bir alıcıyı sil",
    es: "Olvidar un destinatario guardado",
  },
  "Payments to this address count against the daily limit again.": {
    tr: "Bu adrese yapılan ödemeler yeniden günlük limitten düşer.",
    es: "Los pagos a esta dirección vuelven a contar para el límite diario.",
  },
  "Set the daily limit to {amount}": {
    tr: "Günlük limiti {amount} yap",
    es: "Fijar el límite diario en {amount}",
  },
  "One device can send this much to new recipients within 24 hours. The amount is in your vault's token, read with seven decimals.": {
    tr: "Tek cihaz, 24 saat içinde yeni alıcılara bu kadar gönderebilir. Tutar, kasanın token'ı cinsindendir ve yedi ondalıkla okunur.",
    es: "Un solo dispositivo puede enviar esta cantidad a destinatarios nuevos en 24 horas. El importe está en el token de tu bóveda, leído con siete decimales.",
  },
  "Change what the vault follows": {
    tr: "Kasanın izlediklerini değiştir",
    es: "Cambiar lo que sigue la bóveda",
  },
  "The vault locks when one of these packages has an incident, and no longer for others.": {
    tr: "Kasa, bu paketlerden birinde olay açılınca kilitlenir. Başka paketler için artık kilitlenmez.",
    es: "La bóveda se bloquea cuando uno de estos paquetes tiene un incidente, y ya no por otros.",
  },
  Package: {
    tr: "Paket",
    es: "Paquete",
  },
  "{name}, team {owner}": {
    tr: "{name}, ekip {owner}",
    es: "{name}, equipo {owner}",
  },
  Registry: {
    tr: "Kayıt sözleşmesi",
    es: "Registro",
  },
  "Fusebell's registry": {
    tr: "Fusebell'in kayıt sözleşmesi",
    es: "el registro de Fusebell",
  },
  "This page does not know this registry. Incidents that Fusebell's registry learns of would not lock the vault.": {
    tr: "Bu sayfa bu kayıt sözleşmesini tanımıyor. Fusebell'in kayıt sözleşmesine ulaşan olaylar kasayı kilitlemez.",
    es: "Esta página no conoce este registro. Los incidentes que reciba el registro de Fusebell no bloquearían la bóveda.",
  },
  "Add a device to the vault": {
    tr: "Kasaya cihaz ekle",
    es: "Añadir un dispositivo a la bóveda",
  },
  "From now on, this device counts like yours: together with one other it can do everything.": {
    tr: "Bundan sonra bu cihaz da seninkiler gibi sayılır: başka bir cihazla birlikte her şeyi yapabilir.",
    es: "Desde ahora este dispositivo cuenta como los tuyos: junto con otro puede hacerlo todo.",
  },
  "Remove a device from the vault": {
    tr: "Kasadan cihaz çıkar",
    es: "Quitar un dispositivo de la bóveda",
  },
  "This device can no longer sign for the vault.": {
    tr: "Bu cihaz artık kasa için imza atamaz.",
    es: "Este dispositivo ya no puede firmar para la bóveda.",
  },
  "This is the passkey you approve with.": {
    tr: "Bu, şu an onay verdiğin geçiş anahtarı.",
    es: "Es la passkey con la que apruebas.",
  },
  Device: {
    tr: "Cihaz",
    es: "Dispositivo",
  },
  "Stellar account": {
    tr: "Stellar hesabı",
    es: "Cuenta de Stellar",
  },
  "Passkey of this site": {
    tr: "Bu sitenin geçiş anahtarı",
    es: "Passkey de este sitio",
  },
  "Ed25519 key": {
    tr: "Ed25519 anahtarı",
    es: "Clave Ed25519",
  },
  Key: {
    tr: "Anahtar",
    es: "Clave",
  },
  "Checked by contract": {
    tr: "Denetleyen sözleşme",
    es: "La verifica el contrato",
  },
  "This page does not know the contract that checks this device's signatures.": {
    tr: "Bu sayfa, bu cihazın imzalarını denetleyen sözleşmeyi tanımıyor.",
    es: "Esta página no conoce el contrato que verifica las firmas de este dispositivo.",
  },
  "Devices afterwards": {
    tr: "Sonraki cihaz sayısı",
    es: "Dispositivos después",
  },
  "Protect this account with Fusebell": {
    tr: "Bu hesabı Fusebell ile koru",
    es: "Proteger esta cuenta con Fusebell",
  },
  "One device pays saved recipients any amount, and others up to the daily limit. For everything else both devices sign.": {
    tr: "Tek cihaz, kayıtlı alıcılara her tutarı, diğerlerine günlük limite kadar öder. Geri kalan her şeyi iki cihaz imzalar.",
    es: "Un solo dispositivo paga cualquier importe a destinatarios guardados, y a otros hasta el límite diario. Todo lo demás lo firman los dos.",
  },
  "Daily limit": {
    tr: "Günlük limit",
    es: "Límite diario",
  },
  "Waiting time of larger payments": {
    tr: "Büyük ödemelerin bekleme süresi",
    es: "Espera de los pagos mayores",
  },
  "{count} hours": {
    tr: "{count} saat",
    es: "{count} horas",
  },
  "{count} seconds": {
    tr: "{count} saniye",
    es: "{count} segundos",
  },
  "Saved recipient": {
    tr: "Kayıtlı alıcı",
    es: "Destinatario guardado",
  },

  // Refusals
  Refused: { tr: "Reddedildi", es: "Rechazado" },
  "{reason}. Nothing was signed.": {
    tr: "{reason}. Hiçbir şey imzalanmadı.",
    es: "{reason}. No se firmó nada.",
  },
  Close: { tr: "Kapat", es: "Cerrar" },
  "This request is not for Stellar testnet": {
    tr: "Bu istek Stellar testnet için değil",
    es: "Esta solicitud no es para la testnet de Stellar",
  },
  "This request is not for a vault": {
    tr: "Bu istek bir kasa için değil",
    es: "Esta solicitud no es para una bóveda",
  },
  "The payment does not come from this vault": {
    tr: "Ödeme bu kasadan çıkmıyor",
    es: "El pago no sale de esta bóveda",
  },
  "The vault is told to call an unknown contract": {
    tr: "Kasadan bilinmeyen bir sözleşmeyi çağırması isteniyor",
    es: "Se pide a la bóveda que llame a un contrato desconocido",
  },
  "The order is for another account": {
    tr: "Emir başka bir hesap için",
    es: "La orden es para otra cuenta",
  },
  "The order is for another rule of the account": {
    tr: "Emir, hesabın başka bir kuralı için",
    es: "La orden es para otra regla de la cuenta",
  },
  "This page knows no token but test XLM": {
    tr: "Bu sayfa test XLM dışında token tanımıyor",
    es: "Esta página no conoce otro token que XLM de prueba",
  },
  "The account does not know this device": {
    tr: "Hesap bu cihazı tanımıyor",
    es: "La cuenta no conoce este dispositivo",
  },
  "The time for this request is over": {
    tr: "Bu isteğin süresi doldu",
    es: "El tiempo de esta solicitud terminó",
  },
  "The request stays valid for more than an hour": {
    tr: "İstek bir saatten uzun süre geçerli kalıyor",
    es: "La solicitud sigue siendo válida más de una hora",
  },
  "Stellar testnet does not answer": {
    tr: "Stellar testnet yanıt vermiyor",
    es: "La testnet de Stellar no responde",
  },
  "The ledger gave an unexpected answer": {
    tr: "Defterden beklenmeyen bir yanıt geldi",
    es: "El libro mayor dio una respuesta inesperada",
  },
  "The ledger does not know this rule of the account": {
    tr: "Defter, hesabın bu kuralını tanımıyor",
    es: "El libro mayor no conoce esta regla de la cuenta",
  },
  "This page does not know this kind of request": {
    tr: "Bu sayfa bu tür bir isteği tanımıyor",
    es: "Esta página no conoce este tipo de solicitud",
  },
  "The request does not have the expected form": {
    tr: "İstek beklenen biçimde değil",
    es: "La solicitud no tiene la forma esperada",
  },
  "The amount is not positive": { tr: "Tutar sıfırdan büyük değil", es: "El importe no es positivo" },
  "The request ends too early": { tr: "İstek erken bitiyor", es: "La solicitud termina antes de tiempo" },
  "The request is too large": { tr: "İstek çok büyük", es: "La solicitud es demasiado grande" },
  "A name is too long": { tr: "Bir ad çok uzun", es: "Un nombre es demasiado largo" },
  "A name has forbidden characters": {
    tr: "Bir adda izin verilmeyen karakterler var",
    es: "Un nombre tiene caracteres no permitidos",
  },
  "The padding is not empty": { tr: "Dolgu baytları boş değil", es: "El relleno no está vacío" },
  "The request has extra data": { tr: "İstekte fazladan veri var", es: "La solicitud tiene datos de más" },
  "This is not an account authorization": {
    tr: "Bu bir hesap yetkilendirmesi değil",
    es: "Esto no es una autorización de cuenta",
  },
  "This does not call a contract": {
    tr: "Bu istek bir sözleşme çağırmıyor",
    es: "Esto no llama a un contrato",
  },
  "The request hides further calls": {
    tr: "İstek başka çağrılar gizliyor",
    es: "La solicitud oculta otras llamadas",
  },
  "A list is malformed": { tr: "Bir liste bozuk", es: "Una lista está mal formada" },
  "The request contains a value this page cannot show (type {type})": {
    tr: "İstekte bu sayfanın gösteremediği bir değer var (tür {type})",
    es: "La solicitud contiene un valor que esta página no puede mostrar (tipo {type})",
  },
  "Unknown key type": { tr: "Bilinmeyen anahtar türü", es: "Tipo de clave desconocido" },
  "Unknown address type {type}": {
    tr: "Bilinmeyen adres türü {type}",
    es: "Tipo de dirección desconocido {type}",
  },
} satisfies Record<string, { tr: string; es: string }>;

export type Message = keyof typeof TRANSLATIONS;
export type Language = "en" | "tr" | "es";
type Values = Record<string, string | number>;

export const LANGUAGES: Record<Language, string> = { en: "English", tr: "Türkçe", es: "Español" };

const isLanguage = (value: string): value is Language => Object.hasOwn(LANGUAGES, value);

/** The visitor's choice on this page, then the browser's languages in their order. */
export const chooseLanguage = (chosen: string | null, wanted: readonly string[]): Language =>
  [chosen ?? "", ...wanted.map((tag) => tag.slice(0, 2).toLowerCase())].find(isLanguage) ?? "en";

export function translate(language: Language, message: Message, values: Values = {}): string {
  const text: string = language === "en" ? message : TRANSLATIONS[message][language];
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
}

/** Why the page does not sign a request. */
export class Refusal extends Error {
  constructor(
    readonly text: Message,
    readonly values: Values = {},
  ) {
    super(translate("en", text, values));
  }
}
