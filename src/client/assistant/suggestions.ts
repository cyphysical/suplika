import type { PageContext } from './pageContext'

/** What an empty chat offers: a line on what the assistant can do here, and requests to start from. */
export interface Suggestions {
  hint: string
  requests: string[]
}

/**
 * The requests that fit the page now open, each one the assistant's tools can answer. On an appeal's page they follow
 * the department's order from its state: a new appeal gets its citizen, classification and registration; one under
 * consideration, its resolution; one in execution, its request to the provider.
 */
export function suggestionsFor(page: PageContext, appealState?: string): Suggestions {
  if (page.page.startsWith('Сторінка запиту')) {
    return {
      hint: 'Я бачу цей запит і його звернення: можу перевірити постачальника чи знайти іншого.',
      requests: [
        'Чи правильно обрано постачальника? Поясни з тексту звернення',
        'Знайди іншого постачальника для цього запиту',
        'Які запити до цього звернення вже є?',
      ],
    }
  }
  if (page.appealId) {
    const hint = 'Я бачу це звернення: можу прочитати його, заповнити картку й підготувати наступний крок у DocNet.'
    const summary = 'Стисло перекажи, на що скаржиться громадянин'
    switch (appealState) {
      case 'NEW':
        return {
          hint,
          requests: [
            'Визнач громадянина і класифікацію цього звернення',
            'Чи звертався цей громадянин раніше і хто вів його звернення?',
            'Зареєструй це звернення в DocNet',
            summary,
          ],
        }
      case 'ONCONSIDERATION':
        return {
          hint,
          requests: [
            'Підготуй проєкт резолюції для цього звернення',
            'Хто з виконавців уже вів звернення цього громадянина?',
            summary,
          ],
        }
      case 'ONEXECUTION':
        return {
          hint,
          requests: [
            'Підготуй запит до постачальника, на якого скаржиться громадянин',
            'Які запити до постачальників уже є до цього звернення?',
            summary,
          ],
        }
      default:
        return {
          hint,
          requests: [summary, 'Чи звертався цей громадянин раніше і хто вів його звернення?'],
        }
    }
  }
  if (page.citizenId) {
    return {
      hint: 'Я бачу цього громадянина та його звернення.',
      requests: ['Перекажи звернення цього громадянина', 'Які звернення цього громадянина є в DocNet і хто їх вів?'],
    }
  }
  if (page.executorId) {
    return {
      hint: 'Я бачу цього виконавця та його звернення.',
      requests: [
        'Які звернення цього виконавця мають найближчий термін виконання?',
        'Скільки звернень у цього виконавця за кожним станом?',
      ],
    }
  }
  if (page.page.startsWith('Список громадян')) {
    return {
      hint: 'Можу знайти громадянина в Супліці чи в реєстрі DocNet.',
      requests: [
        'Знайди громадянина за прізвищем і покажи його звернення',
        'Знайди громадянина в реєстрі DocNet за ПІБ',
      ],
    }
  }
  if (page.page.startsWith('Список виконавців')) {
    return {
      hint: 'Можу показати навантаження виконавців і їхні звернення.',
      requests: ['У якого виконавця найбільше звернень на виконанні?', 'Скільки звернень у кожного виконавця?'],
    }
  }
  if (page.page.startsWith('Групи питань')) {
    return {
      hint: 'Можу знайти питання в класифікаторі DocNet.',
      requests: [
        'Які групи питань є в класифікаторі?',
        'Яке питання класифікатора підходить для скарги на якість зв’язку?',
      ],
    }
  }
  return {
    hint: 'Можу знайти звернення, громадян і виконавців, підсумувати їх і підготувати наступний крок у DocNet.',
    requests: [
      'Які звернення ще не зареєстровано?',
      'Скільки звернень у Супліці за кожним станом?',
      'Які звернення мають термін виконання цього тижня?',
      'Знайди звернення громадянина за прізвищем',
    ],
  }
}
