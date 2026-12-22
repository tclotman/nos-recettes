// Who shares the menus. Stored with the household's own encrypted files, so nobody else can read it.

/** One device of a person living in the household. The public key lets others send it a new household key. */
export class Resident {
  constructor({ id, name, publicKey } = {}) {
    this.id = id;
    this.name = String(name ?? '').trim().slice(0, 40);
    this.publicKey = publicKey;
  }

  validate() { return this.id && this.name && typeof this.publicKey === 'string' && this.publicKey.length < 200 ? [] : ['Cet appareil ne peut pas être ajouté au foyer.']; }
  toJSON() { const { id, ...data } = this; return data; }
}

/** The household itself: its name and the person who manages it. There is only one, with a fixed id. */
export class House {
  static ID = 'house';

  constructor({ manager, name } = {}) {
    this.id = House.ID;
    this.manager = String(manager ?? '').trim().slice(0, 40);
    this.name = String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  }

  validate() { return this.name && this.manager ? [] : ['Donne un nom au foyer.']; }
  toJSON() { const { id, ...data } = this; return data; }
}
