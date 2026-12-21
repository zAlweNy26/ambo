<script lang="ts" setup>
const { locale } = useI18n()
</script>

<template>
  <section class="panel mx-auto grow">
    <div class="px-4 py-8 sm:px-10">
      <div class="prose-sm prose max-w-[90ch] md:prose-base dark:prose-invert prose-headings:tracking-tight prose-headings:text-highlighted prose-li:marker:text-primary">
        <TermsIt v-if="locale === 'it'" />
        <TermsEn v-else />
      </div>
    </div>
  </section>
</template>
