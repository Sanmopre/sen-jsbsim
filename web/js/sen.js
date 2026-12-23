// A small client for the jsonrpc component of sen. Works in a browser and in Node 22 or later.

export class SenError extends Error {}

export class Sen {
    #socket;
    #nextId = 0;
    #waiting = new Map();
    #interests = new Map();

    constructor(url) {
        this.url = url;
        this.onClose = () => {};
    }

    open() {
        return new Promise((resolve, reject) => {
            const socket = (this.#socket = new WebSocket(this.url));
            socket.onopen = () => resolve(this);
            socket.onerror = () => reject(new SenError(`no answer from ${this.url}`));
            socket.onmessage = event => this.#receive(JSON.parse(event.data));
            socket.onclose = () => {
                for (const { reject } of this.#waiting.values()) reject(new SenError('the connection is gone'));
                this.#waiting.clear();
                this.onClose();
            };
        });
    }

    close() {
        this.#socket?.close();
    }

    call(method, params = {}) {
        return new Promise((resolve, reject) => {
            if (this.#socket?.readyState !== 1) return reject(new SenError('not connected'));
            const id = ++this.#nextId;
            this.#waiting.set(id, { resolve, reject });
            this.#socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
        });
    }

    // Follows all objects that match a query. The handlers get
    //   added(name, properties, className), changed(name, properties, time in ms), removed(name), event(name, event, arguments)
    async watch(interest, query, { properties = true, events = true, rateHz, ...handlers } = {}) {
        this.#interests.set(interest, handlers);
        const all = { type: 'WildcardSelection', value: {} };
        const subscribe = {};
        if (properties) subscribe.properties = pick(properties, all);
        if (events) subscribe.events = pick(events, all);
        if (rateHz) subscribe.maxRateHz = rateHz;
        await this.call('createInterest', { interestName: interest, query, subscribe });
    }

    // Calls a method of an object that some interest matches.
    async invoke(interest, object, method, ...args) {
        const text = await this.call('invoke', {
            interestName: interest, objectName: object, methodName: method, argsJson: JSON.stringify(args),
        });
        return text ? JSON.parse(text) : undefined;
    }

    #receive(message) {
        if (message.id !== undefined && message.id !== null) {
            const waiting = this.#waiting.get(message.id);
            this.#waiting.delete(message.id);
            if (message.error) waiting?.reject(new SenError(message.error.message));
            else waiting?.resolve(message.result);
            return;
        }
        const p = message.params ?? {};
        const to = this.#interests.get(p.interestName);
        if (!to) return;
        if (message.method === 'interestUpdate') {
            for (const name of p.removed) to.removed?.(name);
            for (const o of p.added) to.added?.(o.objectName, valuesOf(o.currentValues), o.qualifiedClassName);
        } else if (message.method === 'propertyChanged') {
            to.changed?.(p.objectName, valuesOf(p.values), Date.parse(p.timestamp));
        } else if (message.method === 'eventTriggered') {
            to.event?.(p.objectName, p.eventName, JSON.parse(p.args));
        }
    }
}

function pick(names, all) {
    return names === true ? all : { type: 'NamedSelection', value: { memberNames: names } };
}

function valuesOf(list) {
    const values = {};
    for (const { propertyName, value } of list) values[propertyName] = JSON.parse(value);
    return values;
}
