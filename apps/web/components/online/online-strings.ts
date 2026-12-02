// Copy for the public online-ordering page. Uzbek (Latin) first, Russian
// second: the two languages the restaurant's guests use. Deliberately separate
// from the staff dictionaries (en/es/fr/it/pt), which have no uz/ru.
export type OnlineLang = "uz" | "ru";

export const ONLINE_LOCALE_TAG: Record<OnlineLang, string> = { uz: "uz-UZ", ru: "ru-RU" };

const STRINGS = {
  uz: {
    title: "Buyurtma berish",
    loading: "Menyu yuklanmoqda...",
    notFound: "Onlayn buyurtma hozircha ishlamayapti.",
    unreachable: "Server bilan aloqa yoʻq. Birozdan soʻng qayta urinib koʻring.",
    retryLoad: "Qayta yuklash",
    noServices: "Hozircha onlayn buyurtma qabul qilinmaydi.",
    emptyMenu: "Menyu hali kiritilmagan.",
    takeaway: "Olib ketish",
    delivery: "Yetkazib berish",
    add: "Qoʻshish",
    basket: "Savat",
    emptyBasket: "Savat boʻsh",
    total: "Jami",
    checkout: "Davom etish",
    back: "Orqaga",
    howToGet: "Qanday olasiz?",
    yourDetails: "Maʼlumotlaringiz",
    name: "Ismingiz",
    phone: "Telefon raqamingiz",
    phoneInvalid: "Telefon raqamini tekshiring",
    address: "Yetkazib berish manzili",
    addressHint: "Koʻcha, uy, kvartira, moʻljal",
    submit: "Buyurtma berish",
    sending: "Yuborilmoqda...",
    doneTitle: "Buyurtma qabul qilindi!",
    orderNumber: "Buyurtma raqami",
    confirmByPhone: "Tez orada sizga qoʻngʻiroq qilib buyurtmani tasdiqlaymiz.",
    noConfirmNeeded: "Buyurtmangiz oshxonaga yuborildi.",
    payOnReceipt: "Toʻlov buyurtmani olganingizda.",
    newOrder: "Yangi buyurtma",
    errNetwork: "Internet bilan aloqa yoʻq. Qayta urinib koʻring.",
    errServer: "Xatolik yuz berdi. Qayta urinib koʻring.",
    errRate: "Juda koʻp urinish. Bir daqiqadan soʻng qayta urinib koʻring.",
    errUnavailable: "Baʼzi taomlar hozir mavjud emas va savatdan olib tashlandi.",
    retry: "Qayta urinish",
    required: "majburiy",
    chooseUpTo: "koʻpi bilan {n}",
    cancel: "Bekor qilish",
    qty: "dona",
  },
  ru: {
    title: "Заказать",
    loading: "Загружаем меню...",
    notFound: "Онлайн-заказ сейчас недоступен.",
    unreachable: "Нет связи с сервером. Попробуйте чуть позже.",
    retryLoad: "Обновить",
    noServices: "Онлайн-заказы сейчас не принимаются.",
    emptyMenu: "Меню ещё не заполнено.",
    takeaway: "Самовывоз",
    delivery: "Доставка",
    add: "Добавить",
    basket: "Корзина",
    emptyBasket: "Корзина пуста",
    total: "Итого",
    checkout: "Продолжить",
    back: "Назад",
    howToGet: "Как получите заказ?",
    yourDetails: "Ваши данные",
    name: "Ваше имя",
    phone: "Номер телефона",
    phoneInvalid: "Проверьте номер телефона",
    address: "Адрес доставки",
    addressHint: "Улица, дом, квартира, ориентир",
    submit: "Оформить заказ",
    sending: "Отправка...",
    doneTitle: "Заказ принят!",
    orderNumber: "Номер заказа",
    confirmByPhone: "Мы скоро позвоним вам, чтобы подтвердить заказ.",
    noConfirmNeeded: "Ваш заказ передан на кухню.",
    payOnReceipt: "Оплата при получении.",
    newOrder: "Новый заказ",
    errNetwork: "Нет соединения. Попробуйте ещё раз.",
    errServer: "Произошла ошибка. Попробуйте ещё раз.",
    errRate: "Слишком много попыток. Повторите через минуту.",
    errUnavailable: "Некоторые блюда сейчас недоступны и удалены из корзины.",
    retry: "Повторить",
    required: "обязательно",
    chooseUpTo: "не более {n}",
    cancel: "Отмена",
    qty: "шт",
  },
} as const;

export type OnlineStringKey = keyof (typeof STRINGS)["uz"];

export function onlineText(lang: OnlineLang, key: OnlineStringKey, vars?: Record<string, string | number>): string {
  let s: string = STRINGS[lang][key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

// Matches kioskContactSchema on the server, so the page can refuse an obviously
// wrong number before sending.
export const PHONE_RE = /^\+?[0-9][0-9 ()-]{6,19}$/;
