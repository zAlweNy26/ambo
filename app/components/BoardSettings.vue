<script lang="ts" setup>
const props = defineProps<{
  speechSupported: boolean
  canDraw: boolean
  pot: number
  sold: number
  winners: Winner[]
}>()

const settings = defineModel<{
  smirk?: Smorfia
  totalPrize: number
  perCard: boolean
  price: number
  playBoard: boolean
  split?: Split
  autoAnnounce: boolean
  drawEvery: number
}>({ required: true })

const autoDraw = defineModel<boolean>('autoDraw', { required: true })

const smirkOptions = SMORFIE.map(value => ({
  label: _Capitalize(value),
  value,
}))

const splittedPrize = computed(() => splitPrize(props.pot, settings.value.split))
const wonPrizes = computed(() => prizeWinners(props.pot, props.winners, settings.value.split))
const customSplit = computed({
  get: () => !!settings.value.split,
  set: on => settings.value.split = on
    ? { ...DEFAULT_SPLIT }
    : undefined,
})
const splitTotal = computed(() => settings.value.split
  ? Object.values(settings.value.split).reduce((a, b) => a + b, 0)
  : 100)
</script>

<template>
  <div class="flex flex-col gap-4">
    <USelect v-model="settings.smirk" :placeholder="$t('board.smirk')" class="w-full"
             :aria-label="$t('board.smirk')" :items="smirkOptions" />
    <USwitch v-if="speechSupported" v-model="settings.autoAnnounce" :disabled="!settings.smirk" :label="$t('board.announcer')" />
    <div class="flex w-full items-center justify-between gap-3">
      <USwitch v-model="autoDraw" :disabled="!canDraw" :label="$t('board.autoDraw')" />
      <UInputNumber v-if="autoDraw" v-model="settings.drawEvery" :min="3" :max="120" size="sm" class="w-24 shrink-0"
                    :format-options="{ style: 'unit', unit: 'second' }" :aria-label="$t('board.drawEvery')" />
    </div>
    <USwitch v-model="settings.playBoard" :label="$t('board.playBoard')" />
    <USwitch v-model="settings.perCard" :label="$t('board.perCard')" />
    <UFormField v-if="settings.perCard" :label="$t('board.price')"
                :help="$t('board.pot', { n: sold, total: $n(pot, 'currency') }, sold)">
      <UInputNumber v-model="settings.price" :min="0.1" :step="0.1" class="w-full" />
    </UFormField>
    <UFormField v-else :label="$t('board.prize')">
      <UInputNumber v-model="settings.totalPrize" :min="0.1" :step="0.1" class="w-full" />
    </UFormField>
    <USwitch v-model="customSplit" :label="$t('board.customSplit')" />
    <dl v-if="pot > 0 || settings.split" class="divide-y divide-default text-sm">
      <template v-for="(value, name) in splittedPrize" :key="name">
        <div v-if="settings.split || isPrizeOn(name)" class="flex items-center justify-between gap-2 py-1.5">
          <dt class="text-muted">
            <span class="capitalize">{{ name }}</span>
            <span v-for="(w, i) in wonPrizes[name]" :key="i" class="block text-sm font-medium text-highlighted">
              <UIcon name="i-tabler-trophy" class="size-3.5 align-[-2px] text-primary" />
              {{ w.player }}<template v-if="wonPrizes[name].length > 1"> · {{ $n(w.amount, 'currency') }}</template>
            </span>
          </dt>
          <dd class="flex items-center gap-2">
            <UInputNumber v-if="settings.split" v-model="settings.split[name]" :min="0" :max="100" size="xs" class="w-20"
                          :format-options="{ style: 'unit', unit: 'percent' }" :aria-label="$t('board.share', { prize: name })" />
            <span class="font-medium tabular-nums">{{ $n(value, 'currency') }}</span>
          </dd>
        </div>
      </template>
    </dl>
    <p v-if="splitTotal !== 100" class="text-sm text-primary">
      {{ $t('board.splitTotal', [splitTotal]) }}
    </p>
  </div>
</template>
