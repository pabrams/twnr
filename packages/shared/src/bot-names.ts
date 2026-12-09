// Name pool for generated bot players, shared by the server supervisor and the CLI.

const FIRST = [
    'Vex',
    'Mara',
    'Silas',
    'Orin',
    'Tess',
    'Kael',
    'Petra',
    'Dax',
    'Lyra',
    'Harlan',
    'Juno',
    'Rigel',
    'Nova',
    'Cass',
    'Edda',
    'Bram',
];

const LAST = [
    'Corrin',
    'Vale',
    'Strix',
    'Marrow',
    'Quill',
    'Fenn',
    'Holt',
    'Sable',
    'Krieg',
    'Tarn',
    'Voss',
    'Ryde',
    'Ashe',
    'Drummond',
    'Pike',
    'Solano',
];

export function randomBotName(taken?: ReadonlySet<string>): string {
    for (let i = 0; i < 20; i++) {
        const name = `${FIRST[Math.floor(Math.random() * FIRST.length)]} ${
            LAST[Math.floor(Math.random() * LAST.length)]
        }`;
        if (!taken?.has(name)) return name;
    }
    return `Drifter ${Math.random().toString(16).slice(2, 6)}`;
}
