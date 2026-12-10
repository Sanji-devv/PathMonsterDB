<?php

$enumDir = $argv[1] ?? __DIR__ . '/../../Valiant-Shade-Web/config/enums';
$outDir = __DIR__ . '/../data';

foreach (['races.php', 'classes.php', 'bab.php'] as $file) {
    if (!is_file("$enumDir/$file")) {
        fwrite(STDERR, "Missing $enumDir/$file\n");
        exit(1);
    }
}

$races = require "$enumDir/races.php";
$classes = require "$enumDir/classes.php";
$bab = require "$enumDir/bab.php";

function clean_text($text)
{
    $text = (string) $text;
    $text = preg_replace('/\s+([,.;:)])/u', '$1', $text);
    $text = preg_replace('/\(\s+/u', '(', $text);
    return trim(preg_replace('/\s{2,}/u', ' ', $text));
}

$skillNames = [
    'acrobatics' => 'Acrobatics', 'appraise' => 'Appraise', 'bluff' => 'Bluff', 'climb' => 'Climb',
    'craft1' => 'Craft', 'craft2' => 'Craft', 'diplomacy' => 'Diplomacy', 'disable_device' => 'Disable Device',
    'disguise' => 'Disguise', 'escape_artist' => 'Escape Artist', 'fly' => 'Fly', 'handle_animal' => 'Handle Animal',
    'heal' => 'Heal', 'intimidate' => 'Intimidate', 'know_arcana' => 'Knowledge (arcana)',
    'know_dungeon' => 'Knowledge (dungeoneering)', 'know_engineer' => 'Knowledge (engineering)',
    'know_engineering' => 'Knowledge (engineering)', 'know_geography' => 'Knowledge (geography)',
    'know_history' => 'Knowledge (history)', 'know_local' => 'Knowledge (local)', 'know_nature' => 'Knowledge (nature)',
    'know_nobility' => 'Knowledge (nobility)', 'know_planes' => 'Knowledge (planes)',
    'know_religion' => 'Knowledge (religion)', 'know_all' => 'Knowledge (all)', 'linguistics' => 'Linguistics',
    'perception' => 'Perception', 'perform1' => 'Perform', 'perform2' => 'Perform', 'profession1' => 'Profession',
    'profession2' => 'Profession', 'ride' => 'Ride', 'sense_motive' => 'Sense Motive',
    'sleight_of_hand' => 'Sleight of Hand', 'spellcraft' => 'Spellcraft', 'stealth' => 'Stealth',
    'survival' => 'Survival', 'swim' => 'Swim', 'use_magic_device' => 'Use Magic Device',
];
$knowledgeAll = ['arcana', 'dungeoneering', 'engineering', 'geography', 'history', 'local', 'nature', 'nobility', 'planes', 'religion'];

$outRaces = [];
foreach ($races as $key => $race) {
    $traits = [];
    foreach (($race['standard_traits']['traits'] ?? []) as $trait) {
        $traits[] = [
            'name' => clean_text($trait['name'] ?? ''),
            'group' => $trait['subcategory'] ?? 'General',
            'text' => clean_text($trait['description'] ?? ''),
        ];
    }
    $alternates = [];
    foreach (($race['alternate_traits'] ?? []) as $alt) {
        $name = clean_text($alt['name'] ?? '');
        $text = clean_text($alt['description'] ?? '');
        // A few source entries split the sentence at a colon: keep the full text.
        if (mb_strlen($name) > 60 && !empty($alt['full_text'])) {
            $text = clean_text($alt['full_text']);
            $name = clean_text(preg_split('/\s(?=[A-Z][a-z]+ [a-z])/u', $name)[0] ?? $name);
            $name = mb_substr($name, 0, 60);
        }
        $alternates[] = [
            'name' => $name,
            'replaces' => clean_text($alt['replaces'] ?? ''),
            'text' => $text,
        ];
    }
    $fcb = [];
    foreach (($race['favored_class_options'] ?? []) as $opt) {
        $fcb[] = ['class' => clean_text($opt['class'] ?? ''), 'bonus' => clean_text($opt['bonus'] ?? '')];
    }
    $outRaces[] = [
        'key' => $key,
        'name' => $race['name'] ?? ucfirst($key),
        'category' => preg_replace('/\s*\(.*\)$/', '', $race['category'] ?? 'Other Races'),
        'race_points' => $race['race_points'] ?? null,
        'traits' => $traits,
        'alternates' => $alternates,
        'favored_class_options' => $fcb,
    ];
}

$babKind = ['bab_section_1' => 'full', 'bab_section_2' => 'three_quarters', 'bab_section_3' => 'half'];
$outClasses = [];
foreach ($classes as $key => $class) {
    $saves = ['fort' => [], 'ref' => [], 'will' => []];
    for ($lvl = 1; $lvl <= 20; $lvl++) {
        foreach (['fort', 'ref', 'will'] as $save) {
            $saves[$save][] = (int) ($class['saves'][$lvl][$save] ?? 0);
        }
    }
    $skills = [];
    foreach (($class['skills'] ?? []) as $skillKey) {
        if ($skillKey === 'know_all') {
            foreach ($knowledgeAll as $k) $skills["Knowledge ($k)"] = true;
            continue;
        }
        if (isset($skillNames[$skillKey])) $skills[$skillNames[$skillKey]] = true;
    }
    $spells = [];
    foreach (($class['spells'] ?? []) as $lvl => $row) {
        $spells[(string) $lvl] = array_values($row);
    }
    $specials = [];
    foreach (($class['specials'] ?? []) as $lvl => $text) {
        $specials[(string) $lvl] = clean_text($text);
    }
    $outClasses[] = [
        'key' => $key,
        'name' => $class['name'] ?? ucfirst($key),
        'category' => $class['category'] ?? 'base',
        'hit_die' => (int) ltrim($class['hit_die'] ?? 'd8', 'd'),
        'bab' => $babKind[$class['bab_table'] ?? ''] ?? 'three_quarters',
        'skill_ranks' => (int) ($class['skill_ranks'] ?? 2),
        'alignment' => $class['alignment'] ?? 'Any',
        'spellcasting' => $class['spellcasting'] ?? 'none',
        'casting_stat' => $class['casting_stat'] ?? 'none',
        'spell_levels' => array_values($class['spell_levels'] ?? []),
        'spells' => (object) $spells,
        'specials' => (object) $specials,
        'saves' => $saves,
        'class_skills' => array_keys($skills),
    ];
}

$flags = JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
file_put_contents("$outDir/pf_races.json", json_encode($outRaces, $flags) . "\n");
file_put_contents("$outDir/pf_classes.json", json_encode($outClasses, $flags) . "\n");
echo 'Exported ' . count($outRaces) . ' races and ' . count($outClasses) . " classes to $outDir\n";
