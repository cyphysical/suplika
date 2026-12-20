package unitybase

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
)

// Condition is a UBQL condition name, as used in a whereList item.
type Condition string

// Conditions accepted by UnityBase. Conditions on one query are combined with AND.
const (
	Equal     Condition = "equal"
	NotEqual  Condition = "notEqual"
	More      Condition = "more"
	MoreEqual Condition = "moreEqual"
	Less      Condition = "less"
	LessEqual Condition = "lessEqual"
	Like      Condition = "like"
	In        Condition = "in"
	IsNull    Condition = "isNull"
	NotIsNull Condition = "notIsNull"
)

// Repository builds a select on one entity, in the style of ClientRepository from @unitybase/ub-pub.
//
// Every method returns a new Repository and leaves the receiver unchanged, so a base query can be shared and extended
// in several directions. Builder methods never fail; problems are reported by ToUBQL and Select.
type Repository struct {
	conn   *Conn
	entity string
	attrs  []string
	where  []where
	order  []order
	limit  *int
	start  *int
}

type where struct {
	attr  string
	cond  Condition
	value any
}

type order struct {
	attr string
	desc bool
}

// Repository starts a select on entity.
func (c *Conn) Repository(entity string) Repository {
	return Repository{conn: c, entity: entity}
}

// Attrs adds attributes to select. Attributes can follow references with dots, such as "docKindID.code".
func (r Repository) Attrs(attrs ...string) Repository {
	r.attrs = append(slices.Clip(r.attrs), attrs...)
	return r
}

// Where adds the condition "attr cond value".
func (r Repository) Where(attr string, cond Condition, value any) Repository {
	r.where = append(slices.Clip(r.where), where{attr: attr, cond: cond, value: value})
	return r
}

// OrderBy adds ascending order by attr.
func (r Repository) OrderBy(attr string) Repository {
	r.order = append(slices.Clip(r.order), order{attr: attr})
	return r
}

// OrderByDesc adds descending order by attr.
func (r Repository) OrderByDesc(attr string) Repository {
	r.order = append(slices.Clip(r.order), order{attr: attr, desc: true})
	return r
}

// Limit sets the maximum number of rows to return.
func (r Repository) Limit(n int) Repository {
	r.limit = &n
	return r
}

// Start sets how many rows to skip.
func (r Repository) Start(n int) Repository {
	r.start = &n
	return r
}

// ubqlItem is one item of a UBQL request.
type ubqlItem struct {
	Entity    string       `json:"entity"`
	Method    string       `json:"method"`
	FieldList []string     `json:"fieldList"`
	WhereList orderedMap   `json:"whereList,omitempty"`
	OrderList orderedMap   `json:"orderList,omitempty"`
	Options   *ubqlOptions `json:"options,omitempty"`
}

type ubqlWhere struct {
	Expression string         `json:"expression"`
	Condition  Condition      `json:"condition"`
	Values     map[string]any `json:"values"`
}

type ubqlOrder struct {
	Expression string `json:"expression"`
	Order      string `json:"order"`
}

type ubqlOptions struct {
	Limit *int `json:"limit,omitempty"`
	Start *int `json:"start,omitempty"`
}

// ToUBQL returns the JSON of the query item that Select sends, without sending it.
func (r Repository) ToUBQL() ([]byte, error) {
	if r.entity == "" {
		return nil, errors.New("unitybase: repository has no entity")
	}

	if len(r.attrs) == 0 {
		return nil, fmt.Errorf("unitybase: select on %s has no attributes", r.entity)
	}

	item := ubqlItem{Entity: r.entity, Method: "select", FieldList: r.attrs}
	if len(r.where) > 0 {
		for i, w := range r.where {
			key := fmt.Sprintf("w%d", i+1)
			item.WhereList = append(item.WhereList, keyValue{key, ubqlWhere{
				Expression: "[" + w.attr + "]",
				Condition:  w.cond,
				Values:     map[string]any{key: w.value},
			}})
		}
	}

	if len(r.order) > 0 {
		for i, o := range r.order {
			dir := "asc"
			if o.desc {
				dir = "desc"
			}

			key := fmt.Sprintf("o%d", i+1)
			item.OrderList = append(item.OrderList, keyValue{key, ubqlOrder{Expression: "[" + o.attr + "]", Order: dir}})
		}
	}

	if r.limit != nil || r.start != nil {
		item.Options = &ubqlOptions{Limit: r.limit, Start: r.start}
	}

	return json.Marshal(item)
}

// orderedMap encodes as a JSON object whose keys keep their order. UnityBase applies orderList items in the order they
// appear, and encoding/json would sort map keys ("o10" before "o2").
type orderedMap []keyValue

type keyValue struct {
	key   string
	value any
}

func (m orderedMap) MarshalJSON() ([]byte, error) {
	var buf bytes.Buffer
	buf.WriteByte('{')
	for i, kv := range m {
		if i > 0 {
			buf.WriteByte(',')
		}

		k, err := json.Marshal(kv.key)
		if err != nil {
			return nil, err
		}

		v, err := json.Marshal(kv.value)
		if err != nil {
			return nil, err
		}

		buf.Write(k)
		buf.WriteByte(':')
		buf.Write(v)
	}

	buf.WriteByte('}')
	return buf.Bytes(), nil
}
