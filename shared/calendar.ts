import type { WeatherType } from './types';

export interface SeoulEventInfo {
  dateLabel: string; // e.g. "2026.12.24 (서울)"
  month: number;
  day: number;
  holidayId: 'christmas' | 'new_year' | 'valentine' | 'samil' | 'children' | 'liberation' | 'halloween' | null;
  holidayName: string | null;
  emoji: string | null;
  suggestedWeather: WeatherType | null;
  greetingBanner: string | null;
}

/** Compute current Seoul (Asia/Seoul) date & active holiday/event. */
export function getSeoulEventInfo(nowMs = Date.now()): SeoulEventInfo {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const [year, monthStr, dayStr] = fmt.format(new Date(nowMs)).split('-');
  const month = Number(monthStr);
  const day = Number(dayStr);
  const dateLabel = `${year}.${monthStr}.${dayStr} (서울)`;

  if (month === 12 && day >= 23 && day <= 26) {
    return {
      dateLabel,
      month,
      day,
      holidayId: 'christmas',
      holidayName: day === 24 ? '크리스마스 이브' : '크리스마스',
      emoji: '🎄',
      suggestedWeather: 'snow',
      greetingBanner: `🎄 서울 기준 ${day === 24 ? '크리스마스 이브' : '크리스마스'}! 중앙 광장에 트리가 세워지고 눈이 내립니다.`,
    };
  }
  if (month === 1 && day <= 2) {
    return {
      dateLabel,
      month,
      day,
      holidayId: 'new_year',
      holidayName: '새해 첫날',
      emoji: '🌅',
      suggestedWeather: 'snow',
      greetingBanner: '🌅 새해 복 많이 받으세요! AI 주민들이 해돋이 소원을 나누고 있습니다.',
    };
  }
  if (month === 2 && day === 14) {
    return {
      dateLabel,
      month,
      day,
      holidayId: 'valentine',
      holidayName: '발렌타인데이',
      emoji: '💝',
      suggestedWeather: 'clear',
      greetingBanner: '💝 발렌타인데이! 부족 커플들의 호감도가 달콤하게 올라갑니다.',
    };
  }
  if (month === 3 && day === 1) {
    return {
      dateLabel,
      month,
      day,
      holidayId: 'samil',
      holidayName: '삼일절',
      emoji: '🇰🇷',
      suggestedWeather: 'clear',
      greetingBanner: '🇰🇷 서울 기준 삼일절입니다.',
    };
  }
  if (month === 5 && day === 5) {
    return {
      dateLabel,
      month,
      day,
      holidayId: 'children',
      holidayName: '어린이날',
      emoji: '🎈',
      suggestedWeather: 'clear',
      greetingBanner: '🎈 어린이날! 자식 MiniBrain AI 모델들이 신나게 뛰어놉니다.',
    };
  }
  if (month === 8 && day === 15) {
    return {
      dateLabel,
      month,
      day,
      holidayId: 'liberation',
      holidayName: '광복절',
      emoji: '🇰🇷',
      suggestedWeather: 'cloudy',
      greetingBanner: '🇰🇷 서울 기준 광복절입니다.',
    };
  }
  if (month === 10 && day === 31) {
    return {
      dateLabel,
      month,
      day,
      holidayId: 'halloween',
      holidayName: '할로윈',
      emoji: '🎃',
      suggestedWeather: 'cloudy',
      greetingBanner: '🎃 할로윈 밤! 모닥불 곁에 으스스한 이야기가 피어오릅니다.',
    };
  }

  return {
    dateLabel,
    month,
    day,
    holidayId: null,
    holidayName: null,
    emoji: null,
    suggestedWeather: null,
    greetingBanner: null,
  };
}
