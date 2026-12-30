/**
 * The page's texts in Turkish and Spanish. The English text is the key, so a text without a
 * translation does not compile. The site that opens this window passes its own language on.
 */

const TRANSLATIONS = {
  "Fusebell approvals": { tr: "Fusebell onayları", es: "Aprobaciones de Fusebell" },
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

  // What every request shows
  "Asked by": { tr: "İsteyen site", es: "Lo solicita" },
  "From vault": { tr: "Kasa", es: "Desde la bóveda" },
  Network: { tr: "Ağ", es: "Red" },
  "Valid until": { tr: "Son geçerlilik", es: "Válido hasta" },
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

export const languageOf = (value: string | null): Language =>
  value === "tr" || value === "es" ? value : "en";

export function translate(language: Language, message: Message, values: Values = {}): string {
  const text: string = language === "en" ? message : TRANSLATIONS[message][language];
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
}

/** Turkish and Spanish swap the two signs: 1,234.5 is 1.234,5 there. */
export const localAmount = (language: Language, amount: string): string =>
  language === "en" ? amount : amount.replace(/[.,]/g, (sign) => (sign === "." ? "," : "."));

/** Why the page does not sign a request. */
export class Refusal extends Error {
  constructor(
    readonly text: Message,
    readonly values: Values = {},
  ) {
    super(translate("en", text, values));
  }
}
