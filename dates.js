const express = require('express');

const app = express();

app.use(express.json());

app.get('/', (req, res) => {
    res.sendFile(__dirname + '/client.html');
});

function parseDate(dateString) {
    if (typeof dateString !== 'string') {
        return { error: 'Дата должна быть строкой в формате ДД.ММ.ГГГГ' };
    }

    if (!/^\d{2}\.\d{2}\.\d{4}$/.test(dateString)) {
        return { error: 'Дата должна соответствовать формату ДД.ММ.ГГГГ' };
    }

    const [day, month, year] = dateString.split('.').map(Number);

    if (year < 1 || year > 9999) {
        return { error: 'Год должен находиться в диапазоне от 0001 до 9999' };
    }

    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);

    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return { error: 'Указана несуществующая календарная дата' };
    }

    return { date };
}

app.post('/api/v1/dates/difference', (req, res) => {
    const { dateFrom, dateTo } = req.body || {};

    if (dateFrom === undefined || dateTo === undefined) {
        return res.status(400).json({
            error: {
                code: 'VALIDATION_ERROR',
                message: 'Поля dateFrom и dateTo обязательны'
            }
        });
    }

    const parsedFrom = parseDate(dateFrom);
    if (parsedFrom.error) {
        return res.status(400).json({
            error: {
                code: 'VALIDATION_ERROR',
                message: parsedFrom.error,
                details: [{ field: 'dateFrom', message: parsedFrom.error }]
            }
        });
    }

    const parsedTo = parseDate(dateTo);
    if (parsedTo.error) {
        return res.status(400).json({
            error: {
                code: 'VALIDATION_ERROR',
                message: parsedTo.error,
                details: [{ field: 'dateTo', message: parsedTo.error }]
            }
        });
    }

    const millisecondsPerDay = 24 * 60 * 60 * 1000;
    const differenceMs = Math.abs(parsedTo.date.getTime() - parsedFrom.date.getTime());
    const days = Math.floor(differenceMs / millisecondsPerDay);

    console.log(`Количество полных дней между ${dateFrom} и ${dateTo}: ${days}`);

    return res.status(200).json({
        data: {
            dateFrom,
            dateTo,
            days
        }
    });
});

app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return res.status(400).json({
            error: {
                code: 'VALIDATION_ERROR',
                message: 'Некорректный JSON'
            }
        });
    }

    console.error(err);
    return res.status(500).json({
        error: {
            code: 'INTERNAL_ERROR',
            message: 'Внутренняя ошибка сервера'
        }
    });
});

module.exports = app;
