import type { EntityDeletion } from '@/components/EntityTable'
import { AppealsController } from '../shared/AppealsController'
import { CitizensController } from '../shared/CitizensController'
import { ExecutorsController } from '../shared/ExecutorsController'

/** Deleting stored appeals, from every table of appeals. */
export const appealDeletion: EntityDeletion = {
  selected: 'вибрані звернення',
  description:
    'Звернення та їхні скани буде видалено із Супліки. У DocNet вони залишаться, і їх можна імпортувати знову.',
  deleted: 'Видалено звернень',
  remove: (ids) => AppealsController.deleteAppeals(ids),
}

export const citizenDeletion: EntityDeletion = {
  selected: 'вибраних громадян',
  description:
    'Громадян буде видалено із Супліки, а їхні звернення залишаться без громадянина, доки їх не імпортують знову. ' +
    'Якщо зверненню призначили громадянина в Супліці, це призначення також буде втрачено. У DocNet громадяни ' +
    'залишаться, і їх можна імпортувати знову.',
  deleted: 'Видалено громадян',
  remove: (ids) => CitizensController.deleteCitizens(ids),
}

export const executorDeletion: EntityDeletion = {
  selected: 'вибраних виконавців',
  description:
    'Виконавців буде видалено із Супліки, а їхні звернення залишаться з ПІБ виконавця, але без посилання на нього, ' +
    'доки виконавців не імпортують знову. У DocNet працівники залишаться, і їх можна імпортувати знову.',
  deleted: 'Видалено виконавців',
  remove: (ids) => ExecutorsController.deleteExecutors(ids),
}
