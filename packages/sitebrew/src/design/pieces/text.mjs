// The few words a built-in piece writes itself. They are sitebrew's, never the owner's, and never state anything about the business.
const TEXT = {
  ko: { closed: '휴무', total: '합계', quantity: '수량', note: '견적용 계산이에요. 이 페이지에서는 주문을 받지 않아요.', noteForm: '고른 메뉴와 합계가 문의 내용에 함께 들어가요.', more: '하나 더', less: '하나 덜', print: '인쇄하기', menu: '메뉴' },
  de: { closed: 'Geschlossen', total: 'Summe', quantity: 'Anzahl', note: 'Nur eine Schätzung. Über diese Seite werden keine Bestellungen angenommen.', noteForm: 'Ihre Auswahl und die Summe werden Ihrer Nachricht hinzugefügt.', more: 'Eins mehr', less: 'Eins weniger', print: 'Drucken', menu: 'Menü' },
  en: { closed: 'Closed', total: 'Total', quantity: 'Quantity', note: 'A quick estimate. This page does not take orders.', noteForm: 'Your picks and the total are added to your message.', more: 'One more', less: 'One fewer', print: 'Print', menu: 'Menu' },
}
export const pieceText = (locale) => TEXT[/^ko/i.test(locale ?? '') ? 'ko' : /^de/i.test(locale ?? '') ? 'de' : 'en']
